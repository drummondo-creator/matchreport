/* BEE tracker: Bluetooth connection, download and decoding.
   What is known so far (from probing the tracker):
   - Service f0001130-…; write commands (plain text) to …1132, replies arrive as notifications on …1131.
   - "firmv" -> 10-byte reply: u32 version, u32 build, u16 battery percent (little-endian).
   - "ubees" -> list of stored sessions: one 30-byte entry each (start record + end record, see below),
     then an end marker: 14 x FF + CRC-16/CCITT-FALSE (little-endian) = FF..FF 21 C3.
   - "udata", sent straight after "ubees" -> every stored session in turn:
       16-byte start marker (record with latitude +90), data packets, 16-byte end marker (latitude -90), FF end marker.
     Data packets are N x 14-byte records + 2 trailing bytes (not a checksum).
   - Record (14 bytes, little-endian): u32 Unix seconds, u16 milliseconds, i32 latitude, i32 longitude.
     Positions are degrees and minutes, NMEA style: 53279000 = 53 deg 27.9000 min (see BEE.dm).
     Samples are recorded 5 times a second. In markers, bytes 10-13 hold session info (byte 11 = session number).
   Sessions are not erased from the tracker by downloading. Raw packets are kept with each session. */
const BEE={
  SVC:'f0001130-0451-4000-b000-000000000000',
  RX:'f0001131-0451-4000-b000-000000000000',
  TX:'f0001132-0451-4000-b000-000000000000',
  dev:null,rx:null,tx:null,onPacket:null,onDisconnect:null,
  hex:u8=>Array.from(u8,b=>b.toString(16).padStart(2,'0').toUpperCase()).join(' '),
  unhex:h=>Uint8Array.from(h.split(' ').filter(Boolean),x=>parseInt(x,16)),
  crc16(u8){let c=0xFFFF;for(const b of u8){c^=b<<8;for(let i=0;i<8;i++)c=c&0x8000?((c<<1)^0x1021)&0xFFFF:(c<<1)&0xFFFF;}return c;},
  crcOk(u8){if(u8.length<3)return null;return BEE.crc16(u8.subarray(0,u8.length-2))===(u8[u8.length-2]|(u8[u8.length-1]<<8));},
  isEnd(u8){return u8.length===16&&u8.subarray(0,14).every(b=>b===0xFF)&&BEE.crcOk(u8);},
  async connect(showAll){
    if(!navigator.bluetooth)throw new Error('Bluetooth is not available in this browser. Use Chrome on Android or Chrome/Edge on a computer.');
    if(!BEE.dev){
      BEE.dev=await navigator.bluetooth.requestDevice(showAll?{acceptAllDevices:true,optionalServices:[BEE.SVC]}
        :{filters:[{namePrefix:'Bee'},{namePrefix:'BEE'},{namePrefix:'bee'},{services:[BEE.SVC]}],optionalServices:[BEE.SVC]});
      BEE.dev.addEventListener('gattserverdisconnected',()=>{BEE.rx=BEE.tx=null;BEE.onDisconnect&&BEE.onDisconnect();});
    }
    const g=await BEE.dev.gatt.connect(),s=await g.getPrimaryService(BEE.SVC);
    BEE.rx=await s.getCharacteristic(BEE.RX);BEE.tx=await s.getCharacteristic(BEE.TX);
    BEE.rx.addEventListener('characteristicvaluechanged',ev=>{const v=ev.target.value;BEE.onPacket&&BEE.onPacket(new Uint8Array(v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength)));});
    await BEE.rx.startNotifications();
    return BEE.dev.name||'BEE';
  },
  disconnect(){try{BEE.dev&&BEE.dev.gatt.connected&&BEE.dev.gatt.disconnect();}catch(e){}},
  forget(){BEE.disconnect();BEE.dev=null;},
  async send(text){const u8=new TextEncoder().encode(text);
    if(BEE.tx.writeValueWithResponse)await BEE.tx.writeValueWithResponse(u8);else await BEE.tx.writeValue(u8);},
  // send a command and collect replies until the end marker, or until it goes quiet
  request(cmd,{quietMs=4000,maxMs=20*60*1000,stopAfterFirst=false,onProgress}={}){
    return new Promise(async(resolve,reject)=>{
      const got=[];let last=Date.now();const t0=Date.now();
      const finish=()=>{clearInterval(iv);BEE.onPacket=null;resolve(got);};
      BEE.onPacket=u8=>{got.push({t:Date.now(),h:BEE.hex(u8)});last=Date.now();onProgress&&onProgress(got);
        if(stopAfterFirst||BEE.isEnd(u8))finish();};
      const iv=setInterval(()=>{if(Date.now()-last>quietMs||Date.now()-t0>maxMs)finish();},250);
      try{await BEE.send(cmd);last=Date.now();}catch(e){clearInterval(iv);BEE.onPacket=null;reject(e);}
    });
  },
  // "firmv" reply (10 bytes): u32 version (2), u32 build (27), u16 battery % (seen 48 then 35 as it drained)
  status(packets){const p=packets.map(x=>BEE.unhex(x.h)).find(u=>u.length===10);if(!p)return null;
    const dv=new DataView(p.buffer),bat=dv.getUint16(8,true);return{version:dv.getUint32(0,true)+'.'+dv.getUint32(4,true),battery:bat<=100?bat:null};},
  // list sessions, then download them all
  async download(onProgress){
    const list=await BEE.request('ubees',{quietMs:2500});
    const entries=list.map(p=>BEE.unhex(p.h)).filter(u=>u.length===30);
    if(!entries.length)return{entries:0,packets:[]};
    await new Promise(r=>setTimeout(r,1200));   // the tracker needs a moment between listing and sending
    let ends=0;
    const packets=await new Promise(async(resolve,reject)=>{
      const got=[];let last=Date.now();
      const finish=()=>{clearInterval(iv);BEE.onPacket=null;resolve(got);};
      BEE.onPacket=u8=>{got.push({t:Date.now(),h:BEE.hex(u8)});last=Date.now();onProgress&&onProgress(got,entries.length);
        if(BEE.isEnd(u8)&&++ends>=entries.length)finish();};
      const iv=setInterval(()=>{if(Date.now()-last>6000)finish();},250);
      try{await BEE.send('udata');last=Date.now();}catch(e){clearInterval(iv);BEE.onPacket=null;reject(e);}
    });
    return{entries:entries.length,packets};
  },
  // raw position -> decimal degrees: DDDMM.mmmm x 1e4, e.g. 53279000 -> 53 + 27.9000/60
  dm(raw){const s=Math.sign(raw),a=Math.abs(raw),d=Math.floor(a/1e6);return s*(d+(a-d*1e6)/1e4/60);},
  // turn a udata stream into sessions with GPS points
  decode(packets){
    const sessions=[];let cur=null;
    for(const pk of packets){const u=BEE.unhex(pk.h),dv=new DataView(u.buffer);
      if(BEE.isEnd(u)){cur=null;continue;}
      if(u.length===16){const t=dv.getUint32(0,true),lat=dv.getInt32(6,true);
        if(lat===90000000){cur={start:t,end:null,num:u[11],points:[],packets:[]};sessions.push(cur);}
        else if(lat===-90000000&&cur){cur.end=t;}
        if(cur)cur.packets.push(pk.h);continue;}
      if(!cur||u.length<16||(u.length-2)%14)continue;
      cur.packets.push(pk.h);
      for(let i=0;i+14<=u.length-2;i+=14){const t=dv.getUint32(i,true)+dv.getUint16(i+4,true)/1000,lat=BEE.dm(dv.getInt32(i+6,true)),lon=BEE.dm(dv.getInt32(i+10,true));
        if(Math.abs(lat)<89.9&&Math.abs(lon)<=180&&!(lat===0&&lon===0))cur.points.push({t,lat,lon});}
    }
    for(const s of sessions){s.noFix=s.points.length<20;if(!s.end&&s.points.length)s.end=Math.round(s.points[s.points.length-1].t);}
    return sessions;
  }
};

/* Storage: sessions live in IndexedDB on this device. */
const DB={
  db:null,
  open(){return DB.db?Promise.resolve(DB.db):new Promise((res,rej)=>{const r=indexedDB.open('matchreport',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('sessions',{keyPath:'id'});
    r.onsuccess=()=>{DB.db=r.result;res(DB.db);};r.onerror=()=>rej(r.error);});},
  async all(){const db=await DB.open();return new Promise((res,rej)=>{const q=db.transaction('sessions').objectStore('sessions').getAll();q.onsuccess=()=>res(q.result.sort((a,b)=>b.start-a.start));q.onerror=()=>rej(q.error);});},
  async put(s){const db=await DB.open();return new Promise((res,rej)=>{const t=db.transaction('sessions','readwrite');t.objectStore('sessions').put(s);t.oncomplete=()=>res();t.onerror=()=>rej(t.error);});},
  async del(id){const db=await DB.open();return new Promise((res,rej)=>{const t=db.transaction('sessions','readwrite');t.objectStore('sessions').delete(id);t.oncomplete=()=>res();t.onerror=()=>rej(t.error);});},
};

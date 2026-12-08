/* BEE tracker: Bluetooth connection, download and decoding.
   What is known so far (from probing the tracker):
   - Service f0001130-…; write commands (plain text) to …1132, replies arrive as notifications on …1131.
   - "firmv" -> 10-byte reply: u32 version, u32 build, u16 battery percent (little-endian).
   - "ubees" -> for each stored session a 30-byte summary record, then (not yet seen) GPS point packets,
     then an end marker: 14 x FF + CRC-16/CCITT-FALSE (little-endian) = FF..FF 21 C3.
   - 30-byte record: bytes 0-3 start time and 14-17 end time (Unix seconds, little-endian);
     bytes 6-9 / 20-23 hold latitudes x1e6 (+90 / -90 when there was no GPS fix). Other bytes unknown.
   Raw packets are always kept, so sessions can be decoded again when the point format is known. */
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
  // split a ubees download into sessions
  decode(packets){
    const sessions=[];let cur=null;
    for(const pk of packets){const u=BEE.unhex(pk.h);
      if(BEE.isEnd(u))break;
      if(u.length===30){const dv=new DataView(u.buffer);
        const start=dv.getUint32(0,true),end=dv.getUint32(14,true);
        if(start>1.5e9&&start<2.5e9){cur={start,end,lat1:dv.getInt32(6,true)/1e6,lat2:dv.getInt32(20,true)/1e6,header:pk.h,packets:[]};sessions.push(cur);continue;}}
      if(cur)cur.packets.push(pk.h);
    }
    for(const s of sessions){s.noFix=Math.abs(s.lat1)>=89.9&&Math.abs(s.lat2)>=89.9;s.points=BEE.decodePoints(s);}
    return sessions;
  },
  // TODO: fill in once a session with a GPS fix has been captured and its point packets are understood.
  decodePoints(session){return[];}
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

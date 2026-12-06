// Поездов на линии по часам (по оперативной модели ГПД): node build3.mjs > /tmp/v.json; node count_trains.mjs /tmp/v.json
import { readFileSync } from 'node:fs';
const j = JSON.parse(readFileSync(process.argv[2],'utf8'));
for (const d of ['weekday','weekend']) {
  const o = j.data.days[d].ops, ex = o.depot.exits.map(e=>e[2]), en = o.depot.entries.map(e=>e[2]);
  const row = [];
  for (let h=5; h<25; h++) {
    const t0=h*3600, t1=t0+3600;
    const inSvc = (t)=> ex.filter(x=>x<=t).length - en.filter(x=>x<=t).length;
    const routes = new Set(o.trips.filter(t=>t[4]>=t0-0&&t[4]<t1&&t[2]===1).map(t=>t[1]));
    let mx=0; for(let t=t0;t<t1;t+=60) mx=Math.max(mx,inSvc(t));
    row.push(`${String(h%24).padStart(2,'0')}:${inSvc(t0)}/${mx}/${routes.size}`);
  }
  console.log(d, '(час: на линии в начале/макс/маршрутов с рейсами)\n ', row.join('  '));
}

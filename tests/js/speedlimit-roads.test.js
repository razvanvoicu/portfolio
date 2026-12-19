const {test} = require('node:test');
const assert = require('node:assert/strict');
const modules = Promise.all([import('../../sites/speedlimit/static/roads.mjs'),import('../../sites/speedlimit/static/config.mjs'),import('../../sites/speedlimit/static/core.mjs')]);
const origin=[103.85,1.3];
const point=(x,y)=>[origin[0]+x/(111194.9266*Math.cos(origin[1]*Math.PI/180)),origin[1]+y/111194.9266];
const feature=(road,limit,id,x)=>[road,limit,id,[point(x,-100),point(x,100)]];

test('Lanai manual sign activates 40 entering the real spur from either approach',async()=>{
  const [m,{CONFIG:c},core]=await modules;
  const data=await import('../../sites/speedlimit/static/network.mjs');
  const signs=await import('../../sites/speedlimit/static/road-data.js');
  const manualId='manual:hillview-avenue-lanai-40';
  assert.equal(signs.SPEED_SIGNS.filter(s=>s[4]===manualId).length,1);
  assert.deepEqual(signs.SPEED_SIGNS.find(s=>s[4]===86695),[103.7621193,1.3570469,40,288.60400129,86695]);
  for(const approach of [null,8986,10717]) {
    let route=data.ROAD_FEATURES.find(f=>f[2]===6084)[3];
    if(approach) {
      let points=data.ROAD_FEATURES.find(f=>f[2]===approach)[3];
      if(core.distance(points.at(-1),route[0])>core.distance(points[0],route[0]))points=[...points].reverse();
      route=[...points,...route];
    }
    const t=new m.RoadDriveTracker(signs.SPEED_SIGNS,c,signs.SCHOOL_SIGNS,data.ROAD_FEATURES,data.ROAD_IDENTITIES);
    t.update(route[0]);
    for(let i=1;i<route.length;i++) {
      const a=route[i-1],b=route[i],steps=Math.ceil(core.distance(a,b)/6);
      for(let j=1;j<=steps;j++)t.update(a.map((v,k)=>v+(b[k]-v)*j/steps));
    }
    assert.equal(t.limit,40,`approach ${approach}`);
    assert.equal(t.sign.id,manualId);
  }
  // The added sign faces entering traffic and must not apply when leaving.
  const t=new m.RoadDriveTracker(signs.SPEED_SIGNS.filter(s=>s[4]===manualId),c,[],[],[]);
  for(const x of [103.7618,103.7619,103.7620,103.7621,103.7622,103.7623])t.update([x,1.35662]);
  assert.equal(t.limit,50);
});
test('parallel roads: ambiguous initially, retain eligible previous road, then switch',async()=>{
  const [m,{CONFIG:c}]=await modules;
  const matcher=new m.RoadMatcher([feature(0,60,1,0),feature(1,70,2,15)],[['A','Road A'],['B','Road B']],c);
  assert.equal(matcher.match(point(7,0),0).state,'uncertain');
  assert.equal(matcher.match(point(7,0),0,'A').road.code,'A');
  assert.equal(matcher.match(point(7,0),180,'B').road.code,'B');
  assert.equal(matcher.match(point(16,0),0,'A').road.code,'B');
  assert.equal(matcher.match(point(100,0),0,'B').state,'unmatched');
  assert.equal(matcher.match(point(0,0),90).state,'unmatched');
  assert.equal(matcher.match(point(0,0),null).state,'heading');
});
test('road limits apply without passing a sign; unresolved stretch uses default fallback',async()=>{
  const [m,{CONFIG:c}]=await modules;
  const t=new m.RoadDriveTracker([],c,[],[feature(0,60,1,0),feature(1,null,2,200)],[['A','Road A'],['B','Road B']]);
  t.update(point(0,0));t.update(point(0,10));assert.equal(t.limit,60);assert.equal(t.sign.kind,'road');
  // New road after a turn; this road has no mapped legal limit.
  t.update(point(200,0));t.update(point(200,10));t.update(point(200,20));t.update(point(200,30));
  assert.equal(t.limit,50);assert.equal(t.roadMatch.road.code,'B');assert.equal(t.sign,null);
});
test('signs remain active on mapped stretches and uncovered stretches clear stale road source',async()=>{
  const [m,{CONFIG:c}]=await modules;
  const sections=[[0,60,1,[point(0,-150),point(0,0)]],[0,null,2,[point(0,0),point(0,160)]]];
  const signs=[
    [...point(0,-110),60,0,1],
    [...point(0,-45),40,180,3],
    [...point(0,-25),40,0,4],
    [...point(0,90),50,0,5],
  ];
  const t=new m.RoadDriveTracker(signs,c,[],sections,[['A','Road A']]);
  for(let y=-140;y<=-60;y+=10)t.update(point(0,y));
  assert.equal(t.limit,60);
  // Passing 40 sign (diff 20) while on mapped 60 proposes 40 immediately without waiting for coverage end.
  for(let y=-50;y<=0;y+=10)t.update(point(0,y));
  assert.equal(t.limit,60);
  assert.equal(t.candidate.limit,40);
  assert.equal(t.candidate.id,4);
  // Leaving mapped coverage keeps the 40 candidate tappable and clears any stale mapped-road sign kind.
  t.update(point(0,10));
  assert.equal(t.roadMatch.road.featureId,2);
  assert.equal(t.limit,60);
  assert.equal(t.candidate.limit,40);
  t.acceptCandidate();
  assert.equal(t.limit,40);
  for(let y=20;y<=100;y+=10)t.update(point(0,y));
  assert.equal(t.limit,50);
  assert.equal(t.sign.id,5);
});
test('a detected turn clears the remembered sign before entering an uncovered road',async()=>{
  const [m,{CONFIG:c}]=await modules;
  const sections=[[0,60,1,[point(0,-150),point(0,0)]],[1,null,2,[point(0,0),point(100,0)]]];
  const t=new m.RoadDriveTracker([[...point(0,-100),70,0,1]],c,[],sections,[['A','Road A'],['B','Road B']]);
  for(let y=-140;y<=0;y+=10)t.update(point(0,y));
  assert.equal(t.limit,70);
  t.update(point(10,0));t.update(point(20,0));
  assert.equal(t.turned,true);
  t.update(point(30,0));t.update(point(40,0));
  assert.equal(t.roadMatch.road.code,'B');
  assert.equal(t.limit,50);
  assert.equal(t.sign,null);
});
test('road-based school entry saves statutory limit and end restores it',async()=>{
  const [m,{CONFIG:c}]=await modules;
  const t=new m.RoadDriveTracker([],c,[
    [...point(0,0),40,0,1,'school-start'],[...point(0,100),null,0,2,'school-end']
  ],[feature(0,60,3,0)],[['A','Road A']]);
  t.update(point(0,-60));t.update(point(0,-50));assert.equal(t.limit,60);
  for(let y=-40;y<=40;y+=10)t.update(point(0,y));
  assert.equal(t.limit,40);assert.equal(t.schoolZone.limit,60);
  for(let y=50;y<=110;y+=10)t.update(point(0,y));assert.equal(t.limit,60);assert.equal(t.schoolZone,null);
});
test('config controls road radius, bearing and ambiguity independently of sign settings',async()=>{
  const [m,{CONFIG:c}]=await modules;
  const matcher=new m.RoadMatcher([feature(0,60,1,0)],[['A','Road A']],{...c,roadMatchDistanceM:10,roadBearingToleranceDeg:20});
  assert.equal(matcher.match(point(9,0),19).state,'matched');
  assert.equal(matcher.match(point(11,0),0).state,'unmatched');
  assert.equal(matcher.match(point(0,0),21).state,'unmatched');
});
test('S 920/2026 statutory coverage: Hillview Ave reverted to 50, Upper Bukit Timah is 60, and directional BKE/PIE limits match travel direction',async()=>{
  const [m,{CONFIG:c}]=await modules;
  const data=await import('../../sites/speedlimit/static/network.mjs');
  // Hillview Avenue main stretch was removed from 60 km/h by S 920/2026 (effective 17 Dec 2026).
  assert.equal(data.ROAD_FEATURES.find(f=>f[2]===3483)[1],null);
  assert.equal(data.ROAD_FEATURES.find(f=>f[2]===6084)[1],null);
  assert.equal(data.ROAD_FEATURES.find(f=>f[2]===5525)[1],null);
  assert.equal(data.NETWORK_INFO.verifiedRoadParts,data.ROAD_FEATURES.filter(f=>f[1]!==null).length);
  assert.ok(data.NETWORK_INFO.verifiedRoadParts>=2500);
  assert.ok(data.NETWORK_INFO.resolvedLampPostClauses>=30);

  // Upper Bukit Timah Road is whole-road 60 km/h per S 920/2026.
  const ubtIndex=data.ROAD_IDENTITIES.findIndex(id=>id[1]==='UPPER BUKIT TIMAH ROAD');
  const ubtFeats=data.ROAD_FEATURES.filter(f=>f[0]===ubtIndex);
  assert.ok(ubtFeats.length>=20);
  assert.ok(ubtFeats.every(f=>f[1]===60));

  // Directional BKE between LP 453 and LP 495 (lat ~1.428): 70 km/h northbound, 90 km/h southbound.
  const matcher=new m.RoadMatcher(data.ROAD_FEATURES,data.ROAD_IDENTITIES,c);
  const bkeNorth=matcher.match([103.7697,1.4285],348);
  const bkeSouth=matcher.match([103.7697,1.4285],168);
  assert.equal(bkeNorth.road.name,'BUKIT TIMAH EXPRESSWAY');
  assert.equal(bkeNorth.road.limit,70);
  assert.equal(bkeSouth.road.name,'BUKIT TIMAH EXPRESSWAY');
  assert.equal(bkeSouth.road.limit,90);

  // PIE corridor near Jalan Eunos / Paya Lebar Way is statutorily mapped 90 km/h; PIE west of Kolam Ayer is 80 km/h.
  const pieEunos=matcher.match([103.9025,1.3252],260);
  assert.equal(pieEunos.road.limit,90);
  const pieWhitley=matcher.match([103.8305,1.3268],285);
  assert.equal(pieWhitley.road.limit,80);
});

test('RoadMatcher respects forwardOnly directional segments',async()=>{
  const [m,{CONFIG:c}]=await modules;
  const matcher=new m.RoadMatcher([
    [0,70,1,[point(0,-100),point(0,100)],1],
    [0,90,2,[point(0,100),point(0,-100)],1],
  ],[['EXP','Test Expressway']],c);
  assert.equal(matcher.match(point(0,0),0).road.limit,70);
  assert.equal(matcher.match(point(0,0),180).road.limit,90);
});

test('sweeping turn resets to 50 only when leaving the matched road, not on a continuous curve or straight road change',async()=>{
  const [m,{CONFIG:c}]=await modules;
  // Build a gentle ~70 deg right curve over ~130 m (never exceeding ~18 deg per 40 m).
  const arc=[];
  let x=0,y=-80;
  for(let i=0;i<=8;i++){arc.push(point(x,y));y+=10;}
  for(let step=1;step<=13;step++){
    const h=step*5.5*Math.PI/180;
    x+=10*Math.sin(h);y+=10*Math.cos(h);
    arc.push(point(x,y));
  }
  const sign60=[...point(0,-40),60,0,1];

  // 1) Continuous road A follows the entire curve -> same road code -> must NOT reset.
  const sameRoad=new m.RoadDriveTracker([sign60],c,[],[[0,null,1,arc]],[['A','Curve Rd']]);
  for(const p of arc)sameRoad.update(p);
  assert.equal(sameRoad.limit,60);
  assert.equal(sameRoad.roadMatch.road.code,'A');

  // 2) Road A stops at y=0 and the sweeping curve is an unmapped slip road -> leaves A -> resets to 50.
  const slipRoad=new m.RoadDriveTracker([sign60],c,[],[[0,null,1,[point(0,-80),point(0,10)]]],[['A','Main Rd']]);
  for(const p of arc)slipRoad.update(p);
  assert.equal(slipRoad.limit,50);
  assert.equal(slipRoad.sign,null);

  // 3) Straight road-name change A -> B -> no heading change -> must NOT reset.
  const straight=new m.RoadDriveTracker([sign60],c,[],
    [[0,null,1,[point(0,-80),point(0,20)]],[1,null,2,[point(0,20),point(0,160)]]],
    [['A','Road A'],['B','Road B']]);
  for(let yy=-80;yy<=140;yy+=10)straight.update(point(0,yy));
  assert.equal(straight.roadMatch.road.code,'B');
  assert.equal(straight.limit,60);
});

test('Jalan Eunos southbound onto PIE West proposes mapped 90 and auto-confirms 90 at sign 83485',async()=>{
  const fs=require('node:fs');
  const path=require('node:path');
  const [m,{CONFIG:c}]=await modules;
  const data=await import('../../sites/speedlimit/static/network.mjs');
  const roadDataSource=fs.readFileSync(path.join(__dirname,'../../sites/speedlimit/static/road-data.js'),'utf8');
  const signs=await import(`data:text/javascript;base64,${Buffer.from(roadDataSource,'utf8').toString('base64')}`);
  const t=new m.RoadDriveTracker(signs.SPEED_SIGNS,c,signs.SCHOOL_SIGNS,data.ROAD_FEATURES,data.ROAD_IDENTITIES);
  // Real GPS trace from Jalan Eunos (past 60 sign 10894) through the PIE West slip road to sign 83485.
  const pts=[
    [103.90519,1.32908],[103.90526,1.32896],[103.90534,1.32884],[103.90541,1.32872],
    [103.90560,1.32834],[103.90574,1.32796],[103.90584,1.32755],[103.90589,1.32707],
    [103.90588,1.32677],[103.90586,1.32651],[103.90583,1.32639],[103.90579,1.32628],
    [103.90575,1.32616],[103.90568,1.32606],[103.90562,1.32596],[103.90555,1.32586],
    [103.90548,1.32577],[103.90540,1.32570],[103.90530,1.32564],[103.90520,1.32559],
    [103.90510,1.32554],[103.90499,1.32551],[103.90489,1.32550],[103.90480,1.32549],
    [103.90469,1.32548],[103.90451,1.32546],[103.90429,1.32543],[103.90402,1.32542],
    [103.90375,1.32539],[103.90349,1.32535],[103.90324,1.32531],[103.90296,1.32526],
    [103.90282,1.32524],[103.90268,1.32521],
  ];
  for(let i=0;i<10;i++)t.update(pts[i]);
  assert.equal(t.limit,60);
  for(let i=10;i<30;i++)t.update(pts[i]);
  assert.equal(t.candidate.limit,90);
  assert.equal(t.candidate.kind,'road');
  for(let i=30;i<pts.length;i++)t.update(pts[i]);
  assert.equal(t.limit,90);
  assert.equal(t.sign.id,83485);
});

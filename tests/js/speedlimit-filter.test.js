const {test} = require('node:test');
const assert = require('node:assert/strict');
const modules = Promise.all([import('../../sites/speedlimit/static/core.mjs'), import('../../sites/speedlimit/static/config.mjs')]);
const origin = [103.85, 1.3];
const point = (x,y) => [origin[0]+x/(111194.9266*Math.cos(origin[1]*Math.PI/180)),origin[1]+y/111194.9266];
const sign = (north, limit, id) => [...point(0,north), limit, 0, id];

async function drive(limits, speed = 0, initial = 80) {
  const [{DriveTracker}, {CONFIG}] = await modules;
  const tracker = new DriveTracker(limits.map((limit,i)=>sign(i*150,limit,i+1)), {...CONFIG,defaultLimitKph:initial});
  for(let y=-60;y<=10;y+=10)tracker.update(point(0,y),speed);
  return tracker;
}

test('differences of 20 or more in either direction create candidates regardless of GPS speed', async () => {
  for(const [actual,incoming] of [[80,50],[90,50],[80,40],[90,40],[60,40],[50,70],[50,90]]) {
    for(const speed of [0,50,90,null]) {
      const t=await drive([incoming],speed,actual);
      assert.equal(t.limit,actual);assert.equal(t.candidate.limit,incoming);
      assert.equal(t.encounters.get(1).handled,true);
    }
  }
  const t=await drive([70]);assert.equal(t.limit,70);assert.equal(t.candidate,null);
});

test('candidate persists past sign expiry, stopped fixes and turns until explicitly accepted', async () => {
  const t=await drive([50]);
  for(let y=20;y<=150;y+=10)t.update(point(0,y));
  assert.equal(t.encounters.has(1),false);
  for(let x=10;x<=100;x+=10)t.update(point(x,150));
  assert.equal(t.limit,80);assert.equal(t.candidate.limit,50);
  assert.equal(t.acceptCandidate(),true);assert.equal(t.limit,50);assert.equal(t.sign.id,1);
  assert.equal(t.candidate,null);assert.equal(t.acceptCandidate(),false);
  t.reset();assert.equal(t.candidate,null);
});

test('an active-limit sign dismisses a proposal; three lower signs propose, swap, then confirm', async () => {
  const same=await drive([50,80]);
  for(let y=20;y<=170;y+=10)same.update(point(0,y));
  assert.equal(same.limit,80);assert.equal(same.candidate,null);assert.equal(same.sign.id,2);
  const t=await drive([50,50,50]);
  for(let y=20;y<=170;y+=10)t.update(point(0,y));
  assert.equal(t.limit,50);assert.equal(t.candidate.limit,80);assert.equal(t.candidate.kind,'default');
  for(let y=180;y<=320;y+=10)t.update(point(0,y));
  assert.equal(t.limit,50);assert.equal(t.candidate,null);assert.equal(t.sign.id,3);
});

test('80 then 80 after the second 50 reverses the swap, then confirms 80', async () => {
  const t=await drive([50,50,80,80]);
  for(let y=20;y<=170;y+=10)t.update(point(0,y));
  assert.equal(t.limit,50);assert.equal(t.candidate.limit,80);
  for(let y=180;y<=320;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.candidate.limit,50);assert.equal(t.sign.id,3);
  for(let y=330;y<=470;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.candidate,null);assert.equal(t.sign.id,4);
});

test('a tap after swapping restores the previous sign or default and clears doubt', async () => {
  const t=await drive([50,50]);
  for(let y=20;y<=170;y+=10)t.update(point(0,y));
  assert.equal(t.acceptCandidate(),true);assert.equal(t.limit,80);
  assert.equal(t.candidate,null);assert.equal(t.sign,null);assert.equal(t.fallbackSign,null);
  const signed=await drive([80,50,50]);
  for(let y=20;y<=320;y+=10)signed.update(point(0,y));
  assert.equal(signed.limit,50);assert.equal(signed.candidate.limit,80);
  assert.equal(signed.candidate.id,1);
  signed.acceptCandidate();assert.equal(signed.limit,80);assert.equal(signed.sign.id,1);
});

test('a third value replaces the candidate even if close to the active limit', async () => {
  const t=await drive([50,70,70]);
  for(let y=20;y<=170;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.candidate.limit,70);
  for(let y=180;y<=320;y+=10)t.update(point(0,y));
  assert.equal(t.limit,70);assert.equal(t.candidate.limit,80);
});

test('a corner recheck cannot confirm the candidate using the same passed sign', async () => {
  const t=await drive([50]);
  for(let x=6;x<=36;x+=6)t.update(point(x,10));
  assert.equal(t.limit,80);assert.equal(t.candidate.limit,50);
});

test('mapped limits follow sign candidate rules without extra weight and clear stale road source on exit',async()=>{
  const [{},{CONFIG}]=await modules;
  const {RoadDriveTracker}=await import('../../sites/speedlimit/static/roads.mjs');
  const features=[[0,80,1,[point(0,-200),point(0,0)]],[0,null,2,[point(0,0),point(0,200)]],[0,60,3,[point(0,200),point(0,400)]]];
  const t=new RoadDriveTracker([sign(-100,50,1)],CONFIG,[],features,[['A','Road A']]);
  for(let y=-150;y<=-120;y+=10)t.update(point(0,y));
  // From default 50, mapped 80 (>=20 diff) becomes a candidate rather than overriding silently.
  assert.equal(t.limit,50);assert.equal(t.candidate.limit,80);assert.equal(t.candidate.kind,'road');
  assert.equal(t.acceptCandidate(),true);
  assert.equal(t.limit,80);assert.equal(t.sign.kind,'road');assert.equal(t.candidate,null);
  // Passing a 50 sign while on mapped 80 proposes 50 as a candidate immediately.
  for(let y=-110;y<=0;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.candidate.limit,50);assert.equal(t.candidate.id,1);
  // Leaving mapped coverage clears the stale mapped-road source while keeping the candidate tappable.
  for(let y=10;y<=100;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.sign,null);assert.equal(t.candidate.limit,50);
  // Entering mapped 60 replaces the 50 candidate with 60 (third value).
  for(let y=110;y<=250;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.candidate.limit,60);assert.equal(t.candidate.kind,'road');
});

test('parallel mapped 70 road proposes candidate without overriding active 80 sign or self-confirming on flicker',async()=>{
  const [{},{CONFIG}]=await modules;
  const {RoadDriveTracker}=await import('../../sites/speedlimit/static/roads.mjs');
  const features=[
    [0,null,1,[point(0,-200),point(0,20)]],
    [1,70,2,[point(0,20),point(0,120)]],
    [0,null,3,[point(0,120),point(0,160)]],
    [1,70,4,[point(0,160),point(0,240)]],
    [0,null,5,[point(0,240),point(0,400)]],
  ];
  const t=new RoadDriveTracker([sign(-100,80,1),sign(300,80,2)],{...CONFIG,defaultLimitKph:80},[],features,[['PIE','PIE'],['WHI','Whitley Road']]);
  for(let y=-150;y<=0;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.sign.id,1);assert.equal(t.candidate,null);
  // Entering mapped Whitley 70 offers 70 as a candidate while keeping 80 active.
  for(let y=10;y<=100;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.sign.id,1);assert.equal(t.candidate.limit,70);assert.equal(t.candidate.kind,'road');
  // Flickering back onto PIE and onto Whitley 70 again must not self-confirm 70.
  for(let y=110;y<=230;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.candidate.limit,70);
  // Passing the next 80 sign on PIE dismisses the 70 candidate.
  for(let y=240;y<=350;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.sign.id,2);assert.equal(t.candidate,null);
});

test('fallback-exit bug: unaccepted stray sign does not overwrite fallbackSign and leaving mapped road clears road source',async()=>{
  const [{},{CONFIG}]=await modules;
  const {RoadDriveTracker}=await import('../../sites/speedlimit/static/roads.mjs');
  const features=[
    [0,null,1,[point(0,-200),point(0,0)]],
    [1,70,2,[point(0,0),point(0,100)]],
    [0,null,3,[point(0,100),point(0,300)]],
  ];
  // Active 80 sign, then stray 40 ramp sign (candidate only), then mapped 70, then back to unmapped.
  const t=new RoadDriveTracker([sign(-150,80,1),sign(-60,40,2)],{...CONFIG,defaultLimitKph:80},[],features,[['PIE','PIE'],['WHI','Whitley Road']]);
  for(let y=-180;y<=-10;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.candidate.limit,40);assert.equal(t.fallbackSign.id,1);
  // Touching mapped 70 replaces the 40 candidate with 70; if user accepts 70 and later exits coverage, fallback restores accepted 80 (not stray 40).
  for(let y=0;y<=40;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.candidate.limit,70);
  t.acceptCandidate();
  assert.equal(t.limit,70);assert.equal(t.sign.kind,'road');assert.equal(t.fallbackSign.id,1);
  for(let y=50;y<=140;y+=10)t.update(point(0,y));
  assert.equal(t.limit,80);assert.equal(t.sign.id,1);assert.notEqual(t.sign.kind,'road');
});

test('explicit school entry clears candidates and restores the actual limit on exit',async()=>{
  const [{DriveTracker},{CONFIG}]=await modules;
  const t=new DriveTracker([sign(0,50,1)],{...CONFIG,defaultLimitKph:80},[
    [...point(0,150),40,0,2,'school-start'],[...point(0,300),null,0,3,'school-end']
  ]);
  for(let y=-60;y<=30;y+=10)t.update(point(0,y));
  assert.equal(t.candidate.limit,50);assert.equal(t.limit,80);
  for(let y=40;y<=170;y+=10)t.update(point(0,y));
  assert.equal(t.candidate,null);assert.equal(t.limit,40);
  for(let y=180;y<=320;y+=10)t.update(point(0,y));
  assert.equal(t.candidate,null);assert.equal(t.limit,80);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function setup(signLimit = 70, schoolSigns = [], initialStorage = {}, roadFeatures = [], roadIdentities = [], additionalSigns = []) {
  const core = await import('../../sites/speedlimit/static/core.mjs');
  const roads = await import('../../sites/speedlimit/static/roads.mjs');
  const { CONFIG } = await import('../../sites/speedlimit/static/config.mjs');
  const { TripRecorder } = await import('../../sites/speedlimit/static/recording.mjs');
  const elements = {};
  const get = id => elements[id] ||= {textContent:'', className:'', style:{}, value:'0', validity:{valid:true}, handlers:{},
    setAttribute(){}, addEventListener(name, fn){this.handlers[name]=fn;}, showModal(){this.open=true;}, close(){this.open=false;}, focus(){}};
  let now = Date.now(), gps, gpsError, cleared = false, saved = {...initialStorage}, gainValues = [], requests = [], statsRequests = [];
  const timers = new Map(); let timerId = 0;
  const docHandlers = {}, winHandlers = {}, bodyClasses = new Set();
  const context = {
    ...core, ...roads, TripRecorder, CONFIG, ROAD_FEATURES:roadFeatures, ROAD_IDENTITIES:roadIdentities, NETWORK_INFO:{geometryDate:'test',verifiedRoadParts:0,roadParts:0}, DATA_INFO:{signCount:1,schoolSignCount:schoolSigns.length,retrieved:new Date(now).toISOString()}, SPEED_SIGNS:[[103.85,1.3,signLimit,0,1],...additionalSigns], SCHOOL_SIGNS:schoolSigns,
    SG_POLYGONS:[[[[103.6,1.2],[104.1,1.2],[104.1,1.5],[103.6,1.5]]]],
    document:{body:{classList:{toggle:(name,on)=>on?bodyClasses.add(name):bodyClasses.delete(name)}},getElementById:get,visibilityState:'visible',addEventListener:(name, fn)=>docHandlers[name]=fn},
    window:{isSecureContext:true, addEventListener:(name, fn)=>winHandlers[name]=fn, confirm:()=>true},
    fetch:async(url,options)=>{
      if (url === '/stats/visit') {
        statsRequests.push({url,body:JSON.parse(options.body)});
        return {ok:true, async json(){return {key:'test-stats-key'};}};
      }
      requests.push({url,body:JSON.parse(options.body)});
      return {ok:true};
    },
    navigator:{geolocation:{watchPosition(success, error){gps=success;gpsError=error;return 1;},clearWatch(){cleared=true;}}},
    localStorage:{getItem:key=>saved[key]??null,setItem:(key,value)=>saved[key]=value},
    setInterval:fn=>{timers.set(++timerId,fn);return timerId;}, clearInterval:id=>timers.delete(id),
    setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},
    Date:class extends Date {static now(){return now;}}, Intl, console,
  };
  context.window.AudioContext = class {
    constructor(){this.state='running';this.currentTime=0;this.destination={};}
    createOscillator(){return {type:'',frequency:{value:0,setValueAtTime(){}},connect(){},start(){}};}
    createGain(){return {gain:{value:0,cancelScheduledValues(){},setValueAtTime(value){gainValues.push(value);},linearRampToValueAtTime(value){gainValues.push(value);}},connect(){}};}
    addEventListener(){} async resume(){this.state='running';}
  };
  const code = fs.readFileSync('sites/speedlimit/static/app.js','utf8').replace(/^import .*;\r?\n/gm,'');
  vm.runInNewContext(code, context);
  return {get, context, saved, docHandlers, winHandlers, timers, gainValues, bodyClasses, requests,
    start:async(acceptInitial=true)=>{await get('start').onclick(); gps({timestamp:now, coords:{latitude:1.2999,longitude:103.85,accuracy:5,speed:0}}); gps({timestamp:now,coords:{latitude:1.3,longitude:103.85,accuracy:5,speed:0}}); if(acceptInitial)get('limit-panel').onclick();}, stop:()=>get('start').onclick(),
    position:(speed, extras={})=>gps({timestamp:now, coords:{latitude:1.3,longitude:103.85,accuracy:5,speed,...extras}}),
    rawPosition:position=>gps(position),
    error:code=>gpsError({code}), advance:ms=>{now+=ms; for(const fn of [...timers.values()])fn();},
    isCleared:()=>cleared,
    tolerance:value=>{get('tolerance').value=String(value);get('tolerance').handlers.change();},
  };
}
test('drive, signed tolerance, continuing alarm, recovery and stop', async () => {
  const app = await setup();
  app.tolerance(2); await app.start();
  app.position(68/3.6);
  assert.equal(app.get('speed').className,'reading good');
  app.position(68.1/3.6);
  assert.equal(app.get('speed').className,'reading over');
  assert.equal(app.get('speed').textContent,'68.1');
  assert.ok(app.gainValues.includes(0.12));
  const pulses = app.gainValues.length; app.advance(500);
  assert.ok(app.gainValues.length > pulses);
  app.position(68/3.6);
  assert.equal(app.gainValues.at(-1),0);
  app.tolerance(-2); app.position(72/3.6);
  assert.equal(app.get('speed').className,'reading good');
  app.position(72.1/3.6);
  assert.equal(app.get('speed').className,'reading over');
  await app.stop();
  assert.equal(app.isCleared(),true);
  assert.equal(app.get('speed').textContent,'—');
  assert.equal(app.gainValues.at(-1),0);
  assert.equal(app.saved['speedlimit.tolerance'],'-2');
});

test('adjustable gentle range switches sound and pink together and persists', async () => {
  const app = await setup(); await app.start();
  app.tolerance(2);
  app.position(71 / 3.6);
  assert.equal(app.bodyClasses.has('severe'), false);
  assert.ok(app.gainValues.includes(0.12));
  app.position(71.1 / 3.6);
  assert.equal(app.bodyClasses.has('severe'), true);
  assert.ok(app.gainValues.includes(0.16));
  const input = app.get('gentle-excess'); input.value = '5'; input.handlers.change();
  assert.equal(app.saved['speedlimit.gentleExcess'], '5');
  assert.equal(app.bodyClasses.has('severe'), false);
  assert.equal(app.gainValues.at(-2), 0.12);
  input.value = '-1'; input.handlers.change(); assert.equal(input.value, '5');
  app.position(73.1 / 3.6); assert.equal(app.bodyClasses.has('severe'), true);
  app.position(68 / 3.6); assert.equal(app.bodyClasses.has('severe'), false);
  assert.equal(app.gainValues.at(-1), 0);
  app.position(74 / 3.6); await app.stop(); assert.equal(app.bodyClasses.has('severe'), false);
});
test('stale GPS, denied permissions, unknown speed and outside Singapore suppress alarms', async () => {
  const app = await setup(); await app.start();
  app.position(30); assert.equal(app.get('speed').className,'reading over');
  app.advance(8100);
  assert.equal(app.get('status').textContent,'GPS SIGNAL LOST');
  assert.equal(app.get('speed').textContent,'—');
  assert.equal(app.gainValues.at(-1),0);
  app.position(null); assert.equal(app.get('speed').textContent,'—');
  app.position(30,{latitude:1.7});
  assert.equal(app.get('status').textContent,'OUTSIDE SINGAPORE');
  assert.equal(app.get('limit').textContent,70);
  app.position(30,{accuracy:80}); assert.equal(app.get('speed').textContent,'108.0');
  app.error(1); assert.match(app.get('status').textContent,/LOCATION DENIED/);
});
test('sign limit persists away from the sign and hiding clears a live alarm', async () => {
  const app = await setup(); await app.start();
  app.position(30,{longitude:103.9});
  assert.equal(app.get('speed').className,'reading over');
  assert.equal(app.get('limit').textContent,70);
  app.position(30); assert.equal(app.get('speed').className,'reading over');
  app.context.document.visibilityState='hidden'; app.docHandlers.visibilitychange();
  assert.equal(app.gainValues.at(-1),0);
  app.context.document.visibilityState='visible'; app.docHandlers.visibilitychange();
  assert.equal(app.get('speed').textContent,'—');
});

test('default 50 appears before starting and sub-60 limits never sound', async () => {
  const app = await setup(50);
  assert.equal(app.get('limit').textContent,50);
  await app.start(); app.position(30);
  assert.equal(app.get('speed').className,'reading over');
  assert.equal(app.gainValues.includes(0.16),false);
  assert.match(app.get('threshold').textContent,/silent/);
});
test('display enters silent school zone then restores the preceding limit and alarm', async () => {
  const app = await setup(60,[[103.85,1.301,40,0,2,'school-start'],[103.85,1.302,null,0,3,'school-end']]);
  await app.start();
  app.position(20,{latitude:1.3008});
  assert.equal(app.get('limit').textContent,60);
  app.gainValues.length = 0;
  app.position(20,{latitude:1.3011});
  assert.equal(app.get('limit').textContent,40);
  assert.equal(app.get('limit-description').textContent,'School zone');
  assert.equal(app.get('speed').className,'reading over');
  assert.equal(app.gainValues.includes(0.16),false);
  app.position(20,{latitude:1.301});
  app.position(20,{latitude:1.3015});
  app.position(20,{latitude:1.3021});
  assert.equal(app.get('limit').textContent,60);
  assert.equal(app.gainValues.includes(0.16),true);
});

test('the number has no undo action and the containing panel accepts candidates', async () => {
  const app = await setup(); await app.start();
  assert.equal(app.get('limit').onclick, undefined);
  assert.equal(app.get('limit').textContent, 70);
  const html = fs.readFileSync('sites/speedlimit/templates/index.html', 'utf8');
  assert.match(html, /<div id="limit"/);
  assert.doesNotMatch(html, /reject-hint/);
});

test('a higher candidate does not suppress active-limit alerts and keyboard acceptance updates them', async () => {
  const app=await setup(60,[],{},[],[],[[103.85,1.301,90,0,2]]);
  await app.start();
  app.position(75/3.6,{latitude:1.3005});
  app.position(75/3.6,{latitude:1.3011});
  assert.equal(app.get('limit').textContent,60);
  assert.equal(app.get('candidate').textContent,90);
  assert.equal(app.get('speed').className,'reading over');
  assert.equal(app.bodyClasses.has('severe'),true);
  assert.ok(app.gainValues.includes(0.16));
  let prevented=false;
  app.get('speed-panel').onkeydown({key:'Enter',preventDefault(){prevented=true;}});
  assert.equal(prevented,true);assert.equal(app.get('limit').textContent,90);
  assert.equal(app.get('candidate').hidden,true);
  assert.equal(app.get('speed').className,'reading good');
  assert.equal(app.bodyClasses.has('severe'),false);
  assert.equal(app.gainValues.at(-1),0);
});

test('default tolerance is 2 and gentle stepper buttons persist changes', async () => {
  const app = await setup();
  assert.equal(app.get('tolerance').value, '2');
  app.get('gentle-plus').onclick(); assert.equal(app.get('gentle-excess').value, '4');
  assert.equal(app.saved['speedlimit.gentleExcess'], '4');
  for (let i = 0; i < 5; i++) app.get('gentle-minus').onclick();
  assert.equal(app.get('gentle-excess').value, '0');
  const restored = await setup(70, [], { 'speedlimit.tolerance': '0' });
  assert.equal(restored.get('tolerance').value, '0');
});

test('Record restores settings, is disabled during a ride, captures hidden and stale GPS fixes and saves on Stop', async () => {
  const app = await setup(70, [], { 'speedlimit.record.password': 'correct', 'speedlimit.record.enabled': 'true' });
  assert.equal(app.get('record').checked, true);
  await app.start(); assert.equal(app.get('record').disabled, true);
  app.advance(9000);
  app.context.document.visibilityState = 'hidden'; app.position(10);
  app.context.document.visibilityState = 'visible'; app.position(15);
  app.rawPosition({timestamp:1, coords:{latitude:1.3,longitude:103.85,accuracy:5,speed:15}});
  assert.equal(app.requests.length, 0);
  await app.stop(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.get('record').disabled, false);
  assert.equal(app.requests.length, 1);
  assert.equal(app.requests[0].body.password, 'correct');
  assert.equal(app.requests[0].body.fixes.length, 5);
  assert.equal(app.requests[0].body.fixes.at(-1).timestamp, 1);
});

test('Record validates before enabling, supports stored-password reuse and re-entry after No', async () => {
  const app = await setup(70, [], { 'speedlimit.record.password': 'correct', 'speedlimit.record.enabled': 'false' });
  app.get('record').checked = true; await app.get('record').onchange();
  assert.equal(app.requests[0].url, '/api/speedlimit/validate');
  assert.equal(app.get('record').checked, true);
  app.get('record').checked = false; await app.get('record').onchange();
  app.context.window.confirm = () => false;
  app.get('record').checked = true;
  const enable = app.get('record').onchange();
  assert.equal(app.get('record-password-dialog').open, true);
  assert.equal(app.get('record-password').type, 'password');
  app.get('show-record-password').checked = true;
  app.get('show-record-password').onchange();
  assert.equal(app.get('record-password').type, 'text');
  app.get('show-record-password').checked = false;
  app.get('show-record-password').onchange();
  assert.equal(app.get('record-password').type, 'password');
  assert.equal(app.get('record').checked, false);
  assert.equal(app.get('start').disabled, true);
  app.get('record-password').value = 'replacement';
  app.get('record-password-form').onsubmit({ preventDefault() {} });
  await enable;
  assert.equal(app.requests.at(-1).body.password, 'replacement');
  assert.equal(app.saved['speedlimit.record.password'], 'replacement');
  assert.equal(app.get('start').disabled, false);
  app.get('record').checked = false; await app.get('record').onchange();
  app.get('show-record-password').checked = true; app.get('show-record-password').onchange();
  app.get('record').checked = true;
  const reopen = app.get('record').onchange();
  assert.equal(app.get('record-password').type, 'password');
  assert.equal(app.get('show-record-password').checked, false);
  app.get('cancel-record-password').onclick(); await reopen;
});

const recordingOn = { 'speedlimit.record.password': 'correct', 'speedlimit.record.enabled': 'true' };
const savedFixes = async app => {
  await app.stop(); await new Promise(resolve => setImmediate(resolve));
  return app.requests.flatMap(request => request.body.fixes || []);
};

test('recorded limits match the display after processing, including skipped fixes', async () => {
  const app = await setup(70, [], recordingOn);
  await app.start(); assert.equal(app.get('limit').textContent, 70);
  app.context.document.visibilityState = 'hidden'; app.position(15);
  app.context.document.visibilityState = 'visible';
  const coords = {latitude:1.3,longitude:103.85,accuracy:5,speed:15};
  app.rawPosition({timestamp:1,coords});
  app.rawPosition({timestamp:app.context.Date.now()+2000,coords});
  app.position(15,{latitude:1.7});
  app.position(15,{latitude:1.3001});
  const fixes = await savedFixes(app);
  assert.equal(fixes[0].speedLimitKph, 50); assert.equal(fixes[0].inference.source, 'default');
  assert.equal(fixes[1].speedLimitKph, 50); assert.equal(fixes[1].inference.source, 'default');
  assert.equal(fixes[1].inference.candidateLimitKph, 70); assert.equal(fixes[1].inference.candidateSignId, 1);
  assert.equal(fixes[1].inference.headingDeg, 0);
  assert.deepEqual(fixes.slice(2,6).map(f => f.inference.processingStatus), ['background','stale','future','outside-singapore']);
  assert.ok(fixes.slice(2,6).every(f => f.speedLimitKph === 70));
  assert.equal(fixes.at(-1).speedLimitKph, 70);
  assert.equal(fixes.at(-1).inference.source, 'sign');
  assert.equal(fixes.at(-1).inference.manualOverride, false);
  assert.equal(fixes.at(-1).inference.rejectedSignId, null);
});

test('recording snapshots preserve school-zone entry and exit limits and source IDs', async () => {
  const app = await setup(60,[[103.85,1.301,40,0,2,'school-start'],[103.85,1.302,null,0,3,'school-end']],recordingOn);
  await app.start(); app.position(20,{latitude:1.3008}); app.position(20,{latitude:1.3011});
  assert.equal(app.get('limit').textContent, 40);
  app.position(20,{latitude:1.3021}); assert.equal(app.get('limit').textContent, 60);
  const fixes = await savedFixes(app);
  const entry = fixes.find(f => f.latitude === 1.3011);
  assert.equal(entry.speedLimitKph, 40); assert.equal(entry.inference.source, 'school-zone');
  assert.equal(entry.inference.signId, 2); assert.equal(entry.inference.schoolZone, true);
  assert.equal(fixes.at(-1).speedLimitKph, 60); assert.equal(fixes.at(-1).inference.schoolZone, false);
});

test('recorded mapped road limit applies on entry and allows real signs on equal footing', async () => {
  const app = await setup(70,[],recordingOn,[[0,60,37,[[103.85,1.299],[103.85,1.301]]]],[['TEST','Test Road']]);
  await app.start(); assert.equal(app.get('limit').textContent, 70);
  const last = (await savedFixes(app)).at(-1);
  assert.equal(last.speedLimitKph, 70); assert.equal(last.inference.source, 'sign');
  assert.equal(last.inference.roadCode, 'TEST'); assert.equal(last.inference.roadName, 'Test Road');
  assert.equal(last.inference.roadFeatureId, 37); assert.equal(last.inference.roadLimitKph, 60);
  assert.equal(last.inference.roadMatchState, 'matched'); assert.equal(last.inference.signId, 1);
});


test('candidate keeps the active limit and alerts independent of vehicle speed until either row accepts it', async () => {
  for (const [speedKph, panel] of [[72,'speed-panel'],[65,'limit-panel'],[0,'speed-panel'],[null,'limit-panel']]) {
    const app = await setup(80, [], recordingOn, [], [], [[103.85,1.301,50,0,2]]);
    await app.start();
    app.position(10/3.6, {latitude:1.3005});
    app.position(speedKph === null ? null : speedKph/3.6, {latitude:1.3011});
    assert.equal(app.get('limit').textContent, 80, `GPS speed ${speedKph}`);
    assert.equal(app.get('candidate').textContent, 50);
    assert.equal(app.get('candidate').hidden, false);
    assert.equal(app.get('speed').className, speedKph === null ? 'reading neutral' : 'reading good');
    assert.equal(app.gainValues.at(-1), 0);
    app.get(panel).onclick();
    assert.equal(app.get('limit').textContent,50);
    assert.equal(app.get('candidate').hidden,true);
    assert.equal(app.get('candidate').textContent,'');
    app.position(60/3.6,{latitude:1.3012});
    assert.equal(app.get('speed').className,'reading over');
    const fixes = await savedFixes(app);
    assert.equal(fixes.at(-1).speedLimitKph, 50);
    assert.equal(fixes.at(-1).inference.signId, 2);
    assert.equal(fixes.at(-1).inference.candidateLimitKph,null);
    const pending=fixes.find(f=>f.latitude===1.3011);
    assert.equal(pending.speedLimitKph,80);
    assert.equal(pending.inference.candidateLimitKph,50);
    assert.equal(pending.inference.candidateSignId,2);
    assert.equal(fixes.at(-1).inference.manualOverride, false);
  }
});

test('automatic sign swaps preserve the alternative, follow the active alert limit and record each stage', async () => {
  const app=await setup(80,[],recordingOn,[],[],[
    [103.85,1.301,50,0,2],[103.85,1.302,50,0,3],
    [103.85,1.303,80,0,4],[103.85,1.304,80,0,5],
  ]);
  await app.start();
  for(const [latitude,active,candidate,over,activeId,candidateId] of [
    [1.3011,80,50,false,1,2],
    [1.3021,50,80,true,3,1],
    [1.3031,80,50,false,4,3],
    [1.3041,80,'',false,5,null],
  ]) {
    app.position(70/3.6,{latitude});
    assert.equal(app.get('limit').textContent,active);
    assert.equal(app.get('candidate').textContent,candidate);
    assert.equal(app.get('candidate').hidden,candidate==='');
    assert.equal(app.get('speed').className,over?'reading over':'reading good');
    assert.equal(app.bodyClasses.has('severe'),over);
  }
  const fixes=await savedFixes(app);
  for(const [latitude,active,candidate,activeId,candidateId] of [
    [1.3011,80,50,1,2],[1.3021,50,80,3,1],[1.3031,80,50,4,3],[1.3041,80,null,5,null],
  ]) {
    const f=fixes.find(f=>f.latitude===latitude);
    assert.equal(f.speedLimitKph,active);assert.equal(f.inference.signId,activeId);
    assert.equal(f.inference.candidateLimitKph,candidate);assert.equal(f.inference.candidateSignId,candidateId);
  }
});

test('either reading panel can restore the previous limit after the second conflicting sign',async()=>{
  for(const panel of ['speed-panel','limit-panel']) {
    const app=await setup(80,[],{},[],[],[[103.85,1.301,50,0,2],[103.85,1.302,50,0,3]]);
    await app.start();
    app.position(70/3.6,{latitude:1.3011});app.position(70/3.6,{latitude:1.3021});
    assert.equal(app.get('limit').textContent,50);assert.equal(app.get('candidate').textContent,80);
    app.get(panel).onclick();
    assert.equal(app.get('limit').textContent,80);assert.equal(app.get('candidate').hidden,true);
    assert.equal(app.get('speed').className,'reading good');
    app.position(70/3.6,{latitude:1.3022});assert.equal(app.get('limit').textContent,80);
  }
});

test('pointerdown anywhere in main readings area accepts candidate immediately, deduplicates trailing click, and keeps Stop independent', async () => {
  const app = await setup(90, [], {}, [], [], [[103.85, 1.301, 50, 0, 2], [103.85, 1.302, 70, 0, 3]]);
  await app.start();
  app.position(80 / 3.6, { latitude: 1.3005 });
  app.position(80 / 3.6, { latitude: 1.3011 });
  assert.equal(app.get('limit').textContent, 90);
  assert.equal(app.get('candidate').textContent, 50);

  // Secondary touch and non-left mouse clicks are ignored.
  app.get('readings').onpointerdown({ isPrimary: false, button: 0, preventDefault() {} });
  app.get('readings').onpointerdown({ isPrimary: true, button: 2, preventDefault() {} });
  assert.equal(app.get('limit').textContent, 90);

  // Primary pointerdown on #readings accepts immediately and prevents default selection/drag.
  let prevented = false;
  app.get('readings').onpointerdown({ isPrimary: true, button: 0, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(app.get('limit').textContent, 50);
  assert.equal(app.get('candidate').hidden, true);
  assert.equal(app.isCleared(), false);

  // A new candidate arriving within the trailing-click window is not accidentally accepted by the synthetic click.
  app.position(50 / 3.6, { latitude: 1.3021 });
  assert.equal(app.get('candidate').textContent, 70);
  app.get('readings').onclick();
  assert.equal(app.get('limit').textContent, 50);
  assert.equal(app.get('candidate').textContent, 70);

  // After the deduplication window, click works normally; Stop button remains completely independent.
  app.advance(600);
  app.get('readings').onclick();
  assert.equal(app.get('limit').textContent, 70);
  assert.equal(app.isCleared(), false);
  await app.stop();
  assert.equal(app.isCleared(), true);
});

test('pagehide stashes an active recording to storage and reopening uploads it automatically', async () => {
  const app = await setup(70, [], recordingOn);
  await app.start();
  app.position(15);
  assert.equal(app.requests.length, 0);
  app.winHandlers.pagehide();
  assert.equal(app.isCleared(), true);
  assert.equal(app.requests.length, 0);
  assert.equal(app.get('retry-recording').hidden, false);
  const pending = JSON.parse(app.saved['speedlimit.record.pending']);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].fixes.length, 3);
  const reopened = await setup(70, [], app.saved);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reopened.requests.length, 1);
  assert.equal(reopened.requests[0].url, '/api/speedlimit/trips');
  assert.equal(reopened.requests[0].body.fixes.length, 3);
  assert.deepEqual(JSON.parse(reopened.saved['speedlimit.record.pending']), []);
});

import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const base='http://127.0.0.1:3011';
const browser=await chromium.launch({headless:true});
const contexts=[]; const restore=[];
try {
  for(const number of [19,20]) {
    const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'no-preference'});
    contexts.push(context);
    const response=await context.request.post(`${base}/api/auth/login`,{data:{email:`user${number}@retro.local`,password:'RetroLocal123!'}});
    if(!response.ok()) throw Error(`Login failed ${response.status()}`);
  }
  const pages=await Promise.all(contexts.map(c=>c.newPage()));
  await Promise.all(pages.map(p=>p.goto(`${base}/board/local-demo`,{waitUntil:'domcontentloaded'})));
  await Promise.all(pages.map(p=>p.locator('.note-card').first().waitFor()));
  await new Promise(resolve=>setTimeout(resolve,3000));
  const snapshot=await (await contexts[0].request.get(`${base}/api/boards/local-demo/realtime`)).json();
  const command=async(noteId,sticker,enabled)=>{
    const data={commandId:randomUUID(),epoch:snapshot.epoch,command:{type:'note.reaction',noteId,sticker,enabled}};
    for(let attempt=0;attempt<3;attempt++) {
      const response=await contexts[0].request.post(`${base}/api/boards/local-demo/commands`,{data});
      if(response.ok()) return;
      if(response.status()<500||attempt===2) throw Error(`Command failed ${response.status()}`);
      await new Promise(resolve=>setTimeout(resolve,300));
    }
  };
  await mkdir('/tmp/retro-live-reactions',{recursive:true});
  for(const [tone,sticker,category] of [['positive','🎉','well'],['negative','😤','didnt']]) {
    const note=snapshot.state.notes.find(n=>n.category===category)??snapshot.state.notes[0];
    const original=(note.reactions?.[sticker]??[]).includes('local-test-user-19');
    restore.push(()=>command(note.id,sticker,original));
    if(original) {await command(note.id,sticker,false); await new Promise(resolve=>setTimeout(resolve,1000));}
    await command(note.id,sticker,true);
    await Promise.all(pages.map(p=>p.waitForFunction(t=>{
      const stage=document.querySelector(`.reaction-theater[data-tone="${t}"]`);
      return stage&&Array.from(stage.querySelectorAll('[data-flight]')).some(el=>{
        const box=el.getBoundingClientRect();
        return Number(getComputedStyle(el).opacity)>.5&&box.right>0&&box.left<innerWidth&&box.bottom>0&&box.top<innerHeight;
      });
    },tone,{timeout:10000})));
    await Promise.all(pages.map((p,index)=>p.screenshot({path:`/tmp/retro-live-reactions/${tone}-${index?'observer':'actor'}.png`})));
    console.log(`${tone}: visible particles on actor and observer screens`);
    await Promise.all(pages.map(p=>p.emulateMedia({reducedMotion:'reduce'})));
    await Promise.all(pages.map(p=>p.waitForFunction(()=>document.querySelector('.reaction-theater').getAnimations({subtree:true}).length===0)));
    await Promise.all(pages.map(p=>p.emulateMedia({reducedMotion:'no-preference'})));
  }
  console.log('Reduced motion cancels both shared effects.');
} finally {
  try { await Promise.all(restore.map(reset=>reset())); console.log("Original reactions restored."); } finally { await browser.close(); }
  await browser.close();
}

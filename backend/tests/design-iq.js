/* اختبارُ مخّ التصميم: بناءٌ جديد وتعديلٌ بمزوّدين وهميّين — node tests/design-iq.js */
process.env.PALNOVAA_CLAUDE_KEY='sk-ant-test';process.env.PALNOVAA_GEMINI_KEY='AQtest';process.env.PALNOVAA_OPENAI_KEY='sk-proj-test';
for(const k of ['PALNOVAA_MODEL','PALNOVAA_API_URL','PALNOVAA_GEMINI_KEYS','PALNOVAA_CLAUDE_KEYS','PALNOVAA_EXTRA_KEYS','PALNOVAA_MODEL_KEY','GEMINI_API_KEY'])process.env[k]='';
const {EventEmitter}=require('events'),https=require('https');
const dbp=require.resolve('../config/database');const sql=[];require.cache[dbp]={id:dbp,filename:dbp,loaded:true,exports:{query:async(q,p)=>{sql.push([q,p]);return{rows:[]}},connect:async()=>({query:async()=>({rows:[]}),release(){}}),on(){}}};
let script=[],log=[];
https.request=(o,cb)=>{const req=new EventEmitter();let body='';req.write=d=>body+=d;req.setTimeout=()=>{};req.destroy=()=>{};req.end=()=>{
  const host=o.hostname;if(!/anthropic|googleapis|openai/.test(host)){setImmediate(()=>req.emit('error',new Error('offline')));return;}
  const j=JSON.parse(body);const model=j.model||o.path.match(/models\/([^:]+)/)[1];
  const r=/openai/.test(host)?{text:'مخطط'}:(script.shift()||{text:'؟'});
  if(!/openai/.test(host))log.push({model,eff:j.output_config&&j.output_config.effort,max:j.max_tokens,size:body.length,msgs:(j.messages||j.contents).length,r:r.err||r.cut||'ok',id:body.includes('هويّةُ التصميم المحفوظة'),sp:body.includes('PalNovaa Design Intelligence')});
  const res=new EventEmitter();res.setEncoding=()=>{};res.statusCode=r.err?r.code||400:200;cb(res);
  setImmediate(()=>{ if(r.err){res.emit('data',JSON.stringify({error:{message:r.err}}));return res.emit('end');}
   let d; const stream=j.stream||/stream/.test(o.path);
   if(/anthropic/.test(host)) d=stream?`data: ${JSON.stringify({type:'message_start',message:{usage:{input_tokens:1000}}})}\n\ndata: ${JSON.stringify({type:'content_block_delta',delta:{type:'text_delta',text:r.text}})}\n\ndata: ${JSON.stringify({type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:500}})}\n\n`:JSON.stringify({content:[{type:'text',text:r.text}],usage:{input_tokens:1000,output_tokens:100}});
   else if(/googleapis/.test(host)) d=stream?`data: ${JSON.stringify({candidates:[{content:{parts:[{text:r.text}]},finishReason:r.cut?undefined:'STOP'}],usageMetadata:{promptTokenCount:1000,candidatesTokenCount:500}})}\r\n\r\n`:JSON.stringify({candidates:[{content:{parts:[{text:r.text}]}}]});
   else d=JSON.stringify({choices:[{message:{content:r.text}}],usage:{prompt_tokens:100,completion_tokens:50}});
   res.emit('data',d); if(r.cut)return res.emit('error',new Error('ECONNRESET')); res.emit('end');});
 };return req;};
const E=require('../routes/engine')._build;
const page=(x='')=>`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>t</title><style>:root{--primary:#111}</style></head><body><button id="print">زر الطباعة</button>${x}<script>document.getElementById('print').onclick=function(){window.print()};</script></body></html>`;
const big=page(Array.from({length:900},(_, i)=>`<div class="row${i}" data-k="${i}">\n<span>عنصر رقم ${i} في السجل</span></div>`).join('\n'));
const DI=require('../design');
const app=(css,body)=>`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>متجر</title><style>${css}</style></head><body>${body}<script>document.body.dataset.ok=1</script></body></html>`;
let ok=0,bad=0;const t=(n,c)=>{if(c){ok++;console.log('OK',n)}else{bad++;console.log('FAIL',n)}};
(async()=>{
 // ١) بناءٌ جديد: المواصفة تُرسل، وتدخل الطلب، وتُحفظ في التطبيق، والتقرير يخرج — ومخالفةٌ مؤكّدة تُصلَح بجولة
 const ev=[];script=[{text:app(':root{--bg:#fff}.x{letter-spacing:2px}','<h1>متجر</h1><a href="#">أ</a><a href="#">ب</a><a href="#">ج</a>')},{text:'<<<<<<< SEARCH\n.x{letter-spacing:2px}\n=======\n.x{}\n>>>>>>> REPLACE'},{text:'سليم'},{text:'سليم'},{text:'سليم'}];log=[];
 await E.runBuildPipeline({prompt:'متجر مجوهرات فاخر',division:'web'},{ident:'t',metered:false,acct:null},e=>ev.push(e));
 console.log("   events",ev.map(e=>e.type+(e.type==="error"?":"+(e.reason||"")+" "+(e.message||""):"")).join(" "));const d=ev.find(e=>e.type==="done"),ds=ev.find(e=>e.type==='design'),rp=ev.find(e=>e.type==='design-report');
 t('design event',ds&&ds.spec&&ds.spec.personality.id==='luxury');
 t('done',!!d); t('embedded',d&&!!DI.read(d.html));
 t('report',rp&&typeof rp.score==='number');console.log('   report',rp&&rp.score,rp&&rp.issues.map(x=>x.rule).join(' '));
 t('gate round asked to fix design',log.length>=2);t('build prompt carries spec',log[0].sp);console.log('   calls',log.length,log.map(l=>l.size).join(','));
 // ٢) تعديل: الهويّة المحفوظة تدخل الطلب، والوسمُ يُستعاد إن حذفه النموذج
 const saved=d.html;const ev2=[];log=[];
 script=[{text:'<<<<<<< SEARCH\n<h1>متجر</h1>\n=======\n<h1>متجرنا</h1>\n>>>>>>> REPLACE'},{text:'سليم'}];
 await E.runBuildPipeline({prompt:'غيّر العنوان إلى متجرنا',currentHtml:saved},{ident:'t',metered:false,acct:null},e=>ev2.push(e));
 const d2=ev2.find(e=>e.type==='done');t('edit done',d2&&/متجرنا/.test(d2.html));t('edit keeps tag',d2&&!!DI.read(d2.html));
 t('edit prompt carries identity',log.length&&log[0].id);
 t('edit report',!!ev2.find(e=>e.type==='design-report'));
 console.log(bad?`\n${bad} FAIL`:'\nALL OK');process.exit(bad?1:0);
})();

/* اختبارُ خطّ البناء بمزوّدين وهميّين وقاعدةٍ وهميّة: node tests/engine-pipeline.js */
process.env.PALNOVAA_CLAUDE_KEY='sk-ant-test';process.env.PALNOVAA_GEMINI_KEY='AQtest';process.env.PALNOVAA_OPENAI_KEY='sk-proj-test';
for(const k of ['PALNOVAA_MODEL','PALNOVAA_API_URL','PALNOVAA_GEMINI_KEYS','PALNOVAA_CLAUDE_KEYS','PALNOVAA_EXTRA_KEYS','PALNOVAA_MODEL_KEY','GEMINI_API_KEY'])process.env[k]='';
const {EventEmitter}=require('events'),https=require('https');
const dbp=require.resolve('../config/database');const sql=[];require.cache[dbp]={id:dbp,filename:dbp,loaded:true,exports:{query:async(q,p)=>{sql.push([q,p]);return{rows:[]}},connect:async()=>({query:async()=>({rows:[]}),release(){}}),on(){}}};
let script=[],log=[];
https.request=(o,cb)=>{const req=new EventEmitter();let body='';req.write=d=>body+=d;req.setTimeout=()=>{};req.destroy=()=>{};req.end=()=>{
  const host=o.hostname;if(!/anthropic|googleapis|openai/.test(host)){setImmediate(()=>req.emit('error',new Error('offline')));return;}
  const j=JSON.parse(body);const model=j.model||o.path.match(/models\/([^:]+)/)[1];
  const r=/openai/.test(host)?{text:'مخطط'}:(script.shift()||{text:'؟'});
  if(!/openai/.test(host))log.push({model,eff:j.output_config&&j.output_config.effort,max:j.max_tokens,size:body.length,msgs:(j.messages||j.contents).length,r:r.err||r.cut||'ok'});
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
async function run(name,b,s,ctx={}){script=s;log=[];const ev=[];await E.runBuildPipeline(b,{ident:'t',metered:false,acct:null,...ctx},e=>ev.push(e));const d=ev.find(e=>e.type==='done'),er=ev.find(e=>e.type==='error');
 const ins=sql.filter(x=>/INSERT INTO engine_events/i.test(x[0])).pop();
 console.log('\n##',name,d?`done mode=${d.mode} applied=${d.applied} len=${d.html.length}`:'ERR '+(er&&er.reason));log.forEach(l=>console.log('  ',JSON.stringify(l)));if(ins)console.log('  ',String(ins[1].find(v=>/\$0/.test(String(v)))||'').slice(0,110));return d;}
const blk=(a,c)=>`<<<<<<< SEARCH\n${a}\n=======\n${c}\n>>>>>>> REPLACE`;
(async()=>{
 let d;
 d=await run('تعديل سهل على كود كبير',{prompt:'غيّر نص زر الطباعة إلى اطبع الآن',currentHtml:big},[{text:blk('<button id="print">زر الطباعة</button>','<button id="print">اطبع الآن</button>')},{text:'سليم'}]);
 console.log(d&&d.html.includes('اطبع الآن')&&d.html.includes('row899')?'OK':'FAIL');
 d=await run('NEED_FULL ⇒ تصعيد',{prompt:'غيّر نص زر الطباعة',currentHtml:big},[{text:'NEED_FULL'},{text:blk('زر الطباعة</button>','طبع</button>')},{text:'سليم'}]);
 console.log(d&&d.html.includes('طبع</button>')?'OK':'FAIL');
 d=await run('مقتطف أخرج ملفاً كاملاً (خطر) والتصعيد يفشل',{prompt:'غيّر نص زر الطباعة',currentHtml:big},[{text:page()},{err:'Overloaded',code:529}]);
 console.log(d&&d.html.includes('row899')?'OK لم يُحذف شيء':'FAIL');
 d=await run('رصيد Claude نفد',{prompt:'غيّر نص زر الطباعة',currentHtml:page(),brand:null},[{err:'Your credit balance is too low to access the Anthropic API'},{text:blk('زر الطباعة</button>','ط</button>')}]);
 console.log(d&&d.html.includes('ط</button>')?'OK':'FAIL');
 const full=page('<p>'+'كلمة طويلة\n'.repeat(400)+'</p>');const cutAt=3500;
 E; require('../routes/engine')._keyPool.markKeyBusy('sk-ant-test',-1);
 d=await run('بناء جديد انقطع في منتصفه',{prompt:'صفحة بسيطة ترحيب'},[{text:full.slice(0,cutAt),cut:'cut'},{text:full.slice(cutAt)},{text:'سليم'}]);
 console.log(d&&/<\/html>/.test(d.html)&&(d.html.match(/<!doctype/gi)||[]).length===1?'OK':'FAIL');
 d=await run('خطأ نهائيّ',{prompt:'صفحة'},[{err:'bad schema'},{err:'bad schema'}]);
 /* المختبر البصريّ: عينٌ وهميّة */
 const eye=require('../engine-eye');eye.available=()=>true;const bad={ok:true,errors:[],issues:[{code:'map_missing',text:'الخريطة لا تظهر'},{code:'contrast',text:'خافت'}]},good={ok:true,errors:[],issues:[{code:'contrast',text:'خافت'}]};
 const ed={prompt:'غيّر نص زر الطباعة',currentHtml:page()},e1={text:blk('زر الطباعة</button>','طبع</button>')},e2={text:blk('طبع</button>','طبع!</button>')};
 let q=[],n=0;eye.look=async()=>{n++;return q.shift()||null};
 q=[bad,good];n=0;d=await run('عين: تعديل صغير كسر الخريطة ⇒ يُصلَح',ed,[e1,e2]);
 console.log(d&&d.html.includes('طبع!')&&n===2?'OK':'FAIL');
 q=[good];n=0;d=await run('عين: تعديل صغير وعيب شكليّ ⇒ لا يُمسّ',ed,[e1,e2]);
 console.log(d&&d.html.includes('طبع</button>')&&n===1&&log.length===1?'OK':'FAIL');
 q=[bad,bad,bad];n=0;d=await run('عين: إصلاح لا ينفع ⇒ يُرفض ويُنبَّه',ed,[e1,e2,e2]);
 console.log(d&&d.html.includes('طبع</button>')?'OK':'FAIL');
 q=[bad,good];n=0;d=await run('عين: على Vercel تعمل',ed,[e1,e2],{reqStart:Date.now()});
 console.log(d&&d.html.includes('طبع!')?'OK':'FAIL');
 q=[bad];n=0;d=await run('عين: Vercel ضاق وقته ⇒ يُسلَّم بلا تعليق',ed,[e1,e2],{reqStart:Date.now()-270000});
 console.log(d&&n===0?'OK':'FAIL');
 q=[];d=await run('عين: لا تستجيب ⇒ لا تُفشل البناء',ed,[e1]);
 console.log(d&&d.html.includes('طبع</button>')?'OK':'FAIL');
 process.exit();
})();

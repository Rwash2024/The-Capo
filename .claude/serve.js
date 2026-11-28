// Local preview only: serves the project folder so the prototype loads its images and sounds.
const http=require("http"),fs=require("fs"),path=require("path");
// "node serve.js app 3000" serves the real game; no arguments serves the project for the prototype.
const root=path.resolve(__dirname,"..",process.argv[2]||".");
const types={".html":"text/html; charset=utf-8",".jpg":"image/jpeg",".png":"image/png",".mp3":"audio/mpeg",".js":"text/javascript",".json":"application/json",".css":"text/css"};
http.createServer((q,r)=>{
  let p=decodeURIComponent(q.url.split("?")[0]);if(p==="/")p=process.argv[2]?"/index.html":"/prototype/ui-look.html";
  const f=path.join(root,p);
  if(!f.startsWith(root+path.sep)||p.includes("/.")){r.writeHead(403);return r.end()}
  fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}
    let type=types[path.extname(f)]||"application/octet-stream";
    // the prototype is a fragment, so give it the same wrapper the published page gets
    if(f.endsWith("ui-look.html"))d='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+d;
    r.writeHead(200,{"content-type":type,"cache-control":"no-store"});r.end(d)});
}).listen(process.argv[3]||process.env.PORT||5178,"127.0.0.1");

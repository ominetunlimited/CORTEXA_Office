const https=require('https'),http=require('http'),fs=require('fs');
https.createServer({key:fs.readFileSync('/tmp/tls/k.pem'),cert:fs.readFileSync('/tmp/tls/c.pem')},(req,res)=>{
  const p=http.request({host:'127.0.0.1',port:4300,path:req.url,method:req.method,headers:req.headers},(r)=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)}); req.pipe(p); p.on('error',()=>{res.writeHead(502);res.end()});
}).listen(4301,'127.0.0.1',()=>console.log('https proxy on 4301'));

const fs=require('node:fs'),path=require('node:path');
const esbuild=require('esbuild');
esbuild.build({
 entryPoints:['./client.js'],bundle:true,minify:true,write:false, outfile:'app.js',target:'es2020',jsx:'automatic',
 plugins:[{name:'project-files',setup(build){
 build.onResolve({filter:/.*/},args=>{
 if(args.path.startsWith('#'))return {path:args.path,external:true};const dir=args.importer?path.dirname(args.importer):__dirname;
 const p=(args.path.startsWith('.')||args.kind==='url-token')?path.resolve(dir,args.path):require.resolve(args.path,{paths:[dir]});
 for(const ext of ['','.tsx','.ts','.js'])if(fs.existsSync(p+ext)&&fs.statSync(p+ext).isFile())return {path:p+ext,namespace:'project'};
 throw Error(p)
 });
 build.onLoad({filter:/.*/,namespace:'project'},args=>({contents:fs.readFileSync(args.path),loader:path.extname(args.path)==='.png'?'dataurl':path.extname(args.path).slice(1)}))
 }}]
}).then(res=>{for(const f of res.outputFiles)fs.writeFileSync(f.path,f.contents)})


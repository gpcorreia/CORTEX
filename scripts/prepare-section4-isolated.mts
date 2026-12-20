import{readFile,writeFile,mkdir,cp}from'node:fs/promises';import path from'node:path';
const root=path.resolve('tmp/section4-visual-integration'),id='729484ce29df89484389ca4e';
const project=path.join(root,'projects/liviara-test-nl-nl'),original=path.resolve('projects/bladder-control-cream-nl-nl');
await mkdir(project,{recursive:true});
for(const folder of ['brand','advertorial/generator','advertorial/copy','content/generator','content/copy','funil/copy','funil/traducao','funil/composition','run'])try{await cp(path.join(original,folder),path.join(project,folder),{recursive:true,force:false});}catch{}
await cp(path.join(original,'content/manifest.json'),path.join(project,'content/manifest.json'));await cp(path.join(original,'product.md'),path.join(project,'product.md'));
for(const kind of ['inputs','workflows','branding','translations']){await mkdir(path.join(root,'state',kind),{recursive:true});const value=JSON.parse(await readFile(path.resolve('data',kind,id+'.json'),'utf8'));if(kind==='workflows')value.projectPath=project;await writeFile(path.join(root,'state',kind,id+'.json'),JSON.stringify(value,null,2));}
for(const page of ['advertorial','content']){const pointer=JSON.parse(await readFile(path.resolve('tmp/download-audit-liviara-final',page+'-latest.json'),'utf8'));const file=path.join(project,'funil/copy/competitor-1',page,'page.json');const capture=JSON.parse(await readFile(file,'utf8'));capture.visualArchive=pointer.directory;await writeFile(file,JSON.stringify(capture));}
console.log(project);

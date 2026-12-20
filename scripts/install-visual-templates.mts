import{readFile,writeFile,mkdir,cp}from'node:fs/promises';import path from'node:path';
const root=path.resolve('tmp/section4-visual-integration'),library=path.resolve('funnelish-library/auditoria-templates-louvidian/Templates');
const manifest=JSON.parse(await readFile(path.join(library,'manifest.json'),'utf8'));
for(const m of manifest){const pointer=JSON.parse(await readFile(path.join(root,'template-'+m.page+'-latest.json'),'utf8')),report=JSON.parse(await readFile(path.join(pointer.directory,'manifest.json'),'utf8'));
 if(!report.views.desktop?.comparison?.passed||!report.views.mobile?.comparison?.passed){console.log('NOT VALIDATED',m.page,report.views.desktop?.comparison?.ratio,report.views.mobile?.comparison?.ratio);continue;}
 const name=path.basename(pointer.directory),dest=path.join(library,m.page,'visual-reference',name);await mkdir(path.dirname(dest),{recursive:true});await cp(pointer.directory,dest,{recursive:true,errorOnExist:true,force:false});
 await writeFile(path.join(library,m.page,'visual-reference.json'),JSON.stringify({version:1,directory:'visual-reference/'+name,url:m.reference_url,desktop:report.views.desktop.comparison,mobile:report.views.mobile.comparison,missingResources:report.resources.filter((r:any)=>r.error)},null,2));
 console.log('Installed',m.page);
}

import sharp from 'sharp';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import path from 'node:path';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=path.resolve('projects/irritation-cream-nl-nl/ads'),planFile=path.resolve('tmp/irritation-ad-edits.json');
const plan=JSON.parse(await readFile(planFile,'utf8'));
await mkdir(path.join(root,'generator'),{recursive:true});
const report:any[]=[];
for(let n=1;n<=11;n++){
 const source=await readFile(path.join(root,'copy',n+'.jpg'));
 const spec=plan.images[String(n)];
 if(!spec){report.push({image:n,status:'pending'});continue;}
 const raw=spec.unchanged?source:await readFile(spec.edited);
 const meta=await sharp(raw).metadata();
 const output=await sharp(raw).webp({lossless:true}).toBuffer();
 const target=path.join(root,'generator',n+'.webp');await writeFile(target,output);
 if(spec.unchanged){const a=await sharp(source).removeAlpha().raw().toBuffer(),b=await sharp(output).removeAlpha().raw().toBuffer();assert(a.equals(b),'Unchanged source pixels must match');}
 assert(source.equals(await readFile(path.join(root,'copy',n+'.jpg'))));
 report.push({image:n,status:'saved',sourceSha256:createHash('sha256').update(source).digest('hex'),outputSha256:createHash('sha256').update(output).digest('hex'),width:meta.width,height:meta.height,changes:spec.changes,unchangedPixels:!!spec.unchanged});
}
await mkdir(path.join(root,'../run'),{recursive:true});
await writeFile(path.join(root,'../run/ads-image-edits-2026-12-16.json'),JSON.stringify({market:['NL','BE'],language:'nl',brand:'Kalmera',images:report,notes:plan.notes,prompts:plan.prompts},null,2));
console.log(JSON.stringify({saved:report.filter(r=>r.status==='saved').length,pending:report.filter(r=>r.status==='pending').map(r=>r.image),files:await readdir(path.join(root,'generator'))}));

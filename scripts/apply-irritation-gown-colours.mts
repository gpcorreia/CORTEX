import sharp from 'sharp';import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';
const results:Record<number,string>={1:'exec-7f305780-a6df-4047-a078-6e2294c5f079.png',2:'exec-d75d1767-4772-4449-8eb8-51df79fc191b.png'};
function hsv(r:number,g:number,b:number){r/=255;g/=255;b/=255;const v=Math.max(r,g,b),min=Math.min(r,g,b),d=v-min;let h=0;if(d){h=v===r?((g-b)/d+(g<b?6:0)):v===g?(b-r)/d+2:(r-g)/d+4;h/=6;}return[h,v?d/v:0,v];}
function rgb(h:number,s:number,v:number){const i=Math.floor(h*6),f=h*6-i,p=v*(1-s),q=v*(1-f*s),t=v*(1-(1-f)*s);return[[v,t,p],[q,v,p],[p,v,t],[p,q,v],[t,p,v],[v,p,q]][i%6].map(c=>Math.round(c*255));}
const planFile='tmp/irritation-ad-edits.json',plan=JSON.parse(await readFile(planFile,'utf8'));
for(const n of [1,2]){
 const image=await sharp(`projects/irritation-cream-nl-nl/ads/copy/${n}.jpg`).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const mask=await readFile(`tmp/irritation-gown-edits/${n}-mask.raw`),out=Buffer.from(image.data);
 const target=await sharp('C:/Users/gonca/.codex/generated_images/01a270d0-81b6-7ec2-bacd-4db6772fec14/'+results[n]).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 let th=0,ts=0,tv=0,count=0,ss=0,sv=0,sourceCount=0;
 for(let i=0;i<target.data.length;i+=4){if(target.data[i+3]<128)continue;const[h,s,v]=hsv(target.data[i],target.data[i+1],target.data[i+2]);if(s>.15&&v>.08&&(n===1?h>.52&&h<.73:h>.25&&h<.52)){th+=h;ts+=s;tv+=v;count++;}}
 assert(count>1000,'Missing recolored fabric reference');th/=count;ts/=count;tv/=count;
 for(let p=0;p<mask.length;p++)if(mask[p]){const i=p*3,[,s,v]=hsv(image.data[i],image.data[i+1],image.data[i+2]);ss+=s;sv+=v;sourceCount++;}
 ss/=sourceCount;sv/=sourceCount;
 for(let p=0;p<mask.length;p++)if(mask[p]){const i=p*3,[,s,v]=hsv(image.data[i],image.data[i+1],image.data[i+2]);const value=rgb(th,Math.min(.92,s*ts/ss),Math.min(1,v*tv/sv));for(let c=0;c<3;c++)out[i+c]=value[c];}
 for(let p=0;p<mask.length;p++)if(!mask[p])for(let c=0;c<3;c++)assert.equal(out[p*3+c],image.data[p*3+c],'Non-garment pixel changed');
 const edited=`tmp/irritation-gown-edits/${n}-final.png`;
 await sharp(out,{raw:{width:image.info.width,height:image.info.height,channels:3}}).png().toFile(edited);
 plan.images[n]={edited,changes:n===1?'Only gown hue changed to dark hospital blue, preserving all non-garment pixels.':'Only gown hue changed to hospital green, preserving all non-garment pixels.'};
 console.log(JSON.stringify({n,nonGarmentPixelsUnchanged:true,fabricPixels:sourceCount,targetHue:th}));
}
plan.notes.push('1/2: Full-photo editing blocked by the image tool; isolated garment editing succeeded. Colors transferred from the edited fabric references; original faces, skin, clinical details and fabric luminance pattern retained.');
await writeFile(planFile,JSON.stringify(plan,null,2));

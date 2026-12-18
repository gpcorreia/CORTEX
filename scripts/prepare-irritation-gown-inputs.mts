import sharp from 'sharp';import{mkdir,writeFile}from'node:fs/promises';
await mkdir('tmp/irritation-gown-edits',{recursive:true});
for(const n of [1,2]){
 const {data,info}=await sharp(`projects/irritation-cream-nl-nl/ads/copy/${n}.jpg`).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const pixels=Buffer.alloc(info.width*info.height*4),alpha=Buffer.alloc(info.width*info.height);let selected=0;
 for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
  const i=(y*info.width+x)*info.channels,r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255,max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
  let h=0;if(d){h=max===r?((g-b)/d+(g<b?6:0)):max===g?(b-r)/d+2:(r-g)/d+4;h/=6;}
  const region=(x<299&&y>=(n===1?225:240)&&y<(n===1?490:525))||(x>302&&y<460);
  const cloth=region&&d/Math.max(max,.001)>(n===1?.08:.15)&&(n===1?h>.24&&h<.51:h>.50&&h<.75);
  if(cloth){const p=(y*info.width+x)*4;pixels[p]=data[i];pixels[p+1]=data[i+1];pixels[p+2]=data[i+2];pixels[p+3]=255;alpha[y*info.width+x]=255;selected++;}
 }
 await sharp(pixels,{raw:{width:info.width,height:info.height,channels:4}}).png().toFile(`tmp/irritation-gown-edits/${n}-fabric.png`);
 await writeFile(`tmp/irritation-gown-edits/${n}-mask.raw`,alpha);
 console.log(JSON.stringify({n,selected,width:info.width,height:info.height}));
}



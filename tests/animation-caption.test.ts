import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readCaption} from '../backend/services/animationText.js';

test('caption paper coverage combines dithered shades instead of rejecting a plain GIF bar',()=>{
 const width=100,height=30,rgb=Buffer.alloc(width*height*3);
 const shades=[95,108,119,130];
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const c=shades[x%4],i=(y*width+x)*3;
  rgb[i]=c;rgb[i+1]=c;rgb[i+2]=c;
 }
 const result=readCaption(rgb,width,{left:0,top:0,width,height});
 assert.ok(result.flat>.7,'nearby paper shades must count together');
});

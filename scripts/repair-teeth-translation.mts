import{readFile,writeFile}from'node:fs/promises';
const file='projects/teeth-paste-nl-nl/funil/traducao/competitor-1/advertorial.json';
const data=JSON.parse(await readFile(file,'utf8'));
let changes=0;
for(const block of data.blocks)if(block.translation?.includes('gebruik dan niet meer kleefcrème')){
 block.translation=block.translation.replace('gebruik dan niet meer kleefcrème','breng dan niet nog meer kleefcrème aan');changes++;
}
if(changes!==1)throw Error('Expected exactly one reviewed translation correction, got '+changes);
await writeFile(file,JSON.stringify(data,null,2));

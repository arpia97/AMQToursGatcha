import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildOfficialReference} from '../src/official-reference.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const versionPattern=/^\d{14}-\d+$/;
async function optional(file){
  try{return await fs.readFile(file,'utf8');}
  catch(error){if(error.code!=='ENOENT')throw error;return null;}
}

export async function syncReference(directory,fetcher=fetch){
  if(!directory)throw Error('Pass the checked-out mirror directory.');
  const manifest=path.join(directory,'manifest.json'),coverage=path.join(directory,'coverage.json');
  const last=JSON.parse(await optional(manifest));
  if(last&&!versionPattern.test(last.version))throw Error('Unrecognized mirror version.');
  // The unqualified URL can return yesterday's cached response for up to 24 hours.
  const url='https://animemusicquiz.com/libraryMasterList?amqtours='+Date.now();
  const response=await fetcher(url,{cache:'no-store',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw Error('Official AMQ returned HTTP '+response.status);
  const reference=buildOfficialReference(await response.json());
  if(!versionPattern.test(reference.version))throw Error('Unrecognized export version.');
  const bytes=JSON.stringify(reference),revision=digest(bytes);
  console.log('Verified AMQ export',reference.version,'with',reference.ids.length,'recordings.');
  if(last&&reference.version.localeCompare(last.version,'en',{numeric:true})<0){
    console.log('Ignoring older export. Keeping',last.version);
    return false;
  }
  if(last?.version===reference.version&&last.revision===revision&&digest(await optional(coverage)??'')===revision){
    console.log('Mirror is already current.');
    return false;
  }
  if(Buffer.byteLength(bytes)>16000000)throw Error('Reference exceeds the mirror reader size limit.');
  await fs.mkdir(directory,{recursive:true});
  await fs.writeFile(coverage,bytes);
  await fs.writeFile(manifest,JSON.stringify({version:reference.version,revision,sourceCheckedAt:Date.now()})+'\n');
  return true;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await syncReference(process.argv[2]);

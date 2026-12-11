import {audioFilename} from './play-watched-selection.js';
import {recordingAliases,sharedRecordingId,sharedSongTypes} from './songbook-identities.js';
import {playAudioSource,recordingDuration} from './play-media.js';
import {unavailableQuizAudio} from '../public/quiz-rules.js';

const verifiedGroups=new Map();

// Known cross-type aliases come from the official AMQ recording IDs and remain
// usable while the Play catalogue reloads or a source drops out of its pools.
export function verifiedSongPlayback(source){
  const id=sharedRecordingId(['audio:'+audioFilename(source)]);
  if(!id||sharedSongTypes(id).size<2)return null;
  const key=id+':'+new URL(source).host;
  if(!verifiedGroups.has(key)){
    const choices=recordingAliases(id).filter(alias=>alias.startsWith('audio:'))
      .map(alias=>playAudioSource(new URL(alias.slice(6),source).href))
      .filter(url=>url&&!unavailableQuizAudio(url));
    if(choices.length<2)return null;
    verifiedGroups.set(key,{choices});
  }
  return longestSongPlayback(source,verifiedGroups.get(key));
}

export async function longestSongPlayback(source,group,measure=recordingDuration){
  if(!group)return {audio:source};
  if(!group.pending||Date.now()>=group.expires){
    group.expires=Date.now()+30000;
    group.pending=(async()=>{
      let best=null,seconds=0,complete=true;
      for(let start=0;start<group.choices.length;start+=4){
        const batch=group.choices.slice(start,start+4);
        const lengths=await Promise.all(batch.map(async url=>{
          try{return await measure(url);}catch{return null;}
        }));
        for(const [index,length] of lengths.entries()){
          if(!length)complete=false;
          if(length>seconds){best=batch[index];seconds=length;}
        }
      }
      group.expires=Date.now()+(complete?3600000:30000);
      return {audio:best,complete};
    })();
  }
  const {audio,complete}=await group.pending;
  return {audio:audio||source,complete};
}

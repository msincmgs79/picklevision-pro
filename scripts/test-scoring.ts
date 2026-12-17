// Run: npx tsx scripts/test-scoring.ts  — checks the side-out and rally rules.
import { replay, scoreCall, MatchEvent, Side } from "../src/lib/competition/scoring";
let seq=0; const r=(w:Side):MatchEvent=>({seq:++seq,at:0,type:"rally",winner:w});
const ok=(c:boolean,m:string)=>{ if(!c){console.error("FAIL",m);process.exitCode=1}else console.log("ok",m)};
let s=replay("sideout11",[]); ok(scoreCall(s)==="0 – 0 – 2","start 0-0-2");
s=replay("sideout11",[r("A")]); ok(scoreCall(s)==="1 – 0 – 2","A scores");
s=replay("sideout11",[r("B")]); ok(s.serving==="B"&&s.server===1&&scoreCall(s)==="0 – 0 – 1","side out from 0-0-2");
s=replay("sideout11",[r("B"),r("A")]); ok(s.serving==="B"&&s.server===2,"second server");
s=replay("sideout11",[r("B"),r("A"),r("A")]); ok(s.serving==="A"&&s.server===1,"side out back");
const g1=Array(11).fill(0).map(()=>r("A")); s=replay("sideout11",g1); ok(s.gameOver&&s.gamesWon.A===1,"game 1 to A 11-0");
s=replay("sideout11",[...g1,r("B")]); ok(s.game===2&&s.score.B===1&&s.serving==="B","game 2 B serves first and scores");
const all=[...g1,...Array(11).fill(0).map(()=>r("B"))]; s=replay("sideout11",all); ok(s.gamesWon.B===1&&s.game===2,"game2 to B");
s=replay("rally15",Array(15).fill(0).map(()=>r("A"))); ok(s.gameOver,"rally 15");
s=replay("rally21",[...Array(20).fill(0).map(()=>r("A")),...Array(20).fill(0).map(()=>r("B")),r("A")]); ok(!s.gameOver,"win by 2 at 21-20");
s=replay("rally21",[...Array(20).fill(0).map(()=>r("A")),...Array(20).fill(0).map(()=>r("B")),r("A"),r("A")]); ok(s.matchOver&&s.winner==="A","rally21 best of 1 match over");

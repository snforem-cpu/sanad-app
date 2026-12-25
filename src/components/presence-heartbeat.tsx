"use client";
import {useEffect} from "react";
import {heartbeatPresence} from "@/lib/messaging";
export default function PresenceHeartbeat(){
 useEffect(()=>{
  let active=true,timer:ReturnType<typeof setInterval>|null=null,lastBeatAt=0;
  const beat=async()=>{if(!active||document.visibilityState!=="visible"||Date.now()-lastBeatAt<55000)return;try{await heartbeatPresence();lastBeatAt=Date.now();}catch{/* signed-out sessions have no presence record */}};
  const start=()=>{void beat();if(timer)clearInterval(timer);timer=setInterval(()=>void beat(),60000);};
  start();const auth=()=>{lastBeatAt=0;start();};const visibility=()=>{if(document.visibilityState==="visible")void beat();};
  window.addEventListener("sanad-auth-changed",auth);document.addEventListener("visibilitychange",visibility);
  return()=>{active=false;if(timer)clearInterval(timer);window.removeEventListener("sanad-auth-changed",auth);document.removeEventListener("visibilitychange",visibility);};
 },[]);
 return null;
}

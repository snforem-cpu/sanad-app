"use client";
import {useEffect} from "react";
import {getCloudflareAccessToken} from "@/lib/cloudflare-auth-client";
import {heartbeatPresence} from "@/lib/messaging";
export default function PresenceHeartbeat(){
 useEffect(()=>{
  let active=true,timer:ReturnType<typeof setInterval>|null=null;
  const beat=async()=>{if(!active||document.visibilityState!=="visible"||!getCloudflareAccessToken())return;try{await heartbeatPresence();}catch{/* signed-out sessions or offline clients have no presence heartbeat */}};
  const start=()=>{void beat();if(timer)clearInterval(timer);timer=setInterval(()=>void beat(),60000);};
  start();const auth=()=>start();const visibility=()=>{if(document.visibilityState==="visible")void beat();};
  window.addEventListener("sanad-auth-changed",auth);document.addEventListener("visibilitychange",visibility);
  return()=>{active=false;if(timer)clearInterval(timer);window.removeEventListener("sanad-auth-changed",auth);document.removeEventListener("visibilitychange",visibility);};
 },[]);
 return null;
}

"use client";
import {useEffect,useState} from "react";
import {getMemberProfile,socialMediaUrl} from "@/lib/social";
import {getProfileImageUrl} from "@/lib/media-storage";
export default function ProfileIdentity({userId,name,className="",size=40,disabled=false}:{userId?:string;name:string;className?:string;size?:number;disabled?:boolean}){
 const [avatar,setAvatar]=useState(""),[profileName,setProfileName]=useState(""),[username,setUsername]=useState("");
 useEffect(()=>{let live=true;if(userId){getMemberProfile(userId).then(p=>{if(live&&p){if(p.avatarId){const isB2=p.avatarId.startsWith(userId+"/avatar/");if(isB2)void getProfileImageUrl("avatar",p.avatarId,userId).then(url=>{if(live)setAvatar(url);}).catch(()=>{});else setAvatar(socialMediaUrl(p.avatarId));}if(p.displayName)setProfileName(p.displayName);if(p.username)setUsername(p.username);}}).catch(()=>{});}return()=>{live=false};},[userId]);
 const content=<><span style={{width:size,height:size}} className="grid shrink-0 place-items-center overflow-hidden rounded-full bg-emerald-100 font-black text-sanad-700">{avatar?<img src={avatar} alt="" className="h-full w-full object-cover"/>:name?.slice(0,1)||"س"}</span><span className="min-w-0 truncate"><span className="block">{profileName||name||"عضو سند"}</span>{username&&<span dir="ltr" className="block text-[10px] font-medium text-slate-400">@{username}</span>}</span></>;
 if(disabled||!userId)return <span className={`inline-flex min-w-0 items-center gap-2 ${className}`}>{content}</span>;
 return <a href={username?`/sanad-app/profile/?username=${encodeURIComponent(username)}`:`/sanad-app/profile/?id=${encodeURIComponent(userId)}`} className={`inline-flex min-w-0 items-center gap-2 text-right hover:text-sanad-700 ${className}`}>{content}</a>;
}

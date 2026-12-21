"use client";
import {useEffect,useState} from "react";
import MessagingCenter from "@/components/messaging-center";
export default function MessagesPage(){
 const [conversationId,setConversationId]=useState<string|null>(null);
 useEffect(()=>{const params=new URLSearchParams(window.location.search);setConversationId(params.get("openConversation"));},[]);
 return <MessagingCenter open onClose={()=>{window.location.href="../";}} initialConversationId={conversationId}/>;
}

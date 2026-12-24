const { Client, TablesDB, Storage, Permission, Role, Query } = require("node-appwrite");
const endpoint=process.env.APPWRITE_ENDPOINT, projectId=process.env.APPWRITE_PROJECT_ID, apiKey=process.env.APPWRITE_API_KEY;
if(!endpoint||!projectId||!apiKey)throw new Error("Missing Appwrite setup environment variables.");
const client=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey), tables=new TablesDB(client), storage=new Storage(client), databaseId="sanad";
const definitions={
 social_posts:[["ownerId","varchar",36],["ownerName","varchar",100],["ownerType","varchar",12],["body","text"],["mediaId","varchar",36],["mediaType","varchar",12],["createdAt","datetime"],["sharedPostId","varchar",36]],
 social_follows:[["ownerId","varchar",36],["followerId","varchar",36],["createdAt","datetime"]],
 social_reactions:[["postId","varchar",36],["userId","varchar",36]],
 social_comments:[["postId","varchar",36],["ownerId","varchar",36],["ownerName","varchar",100],["ownerType","varchar",12],["body","text"],["createdAt","datetime"]],
 user_profiles:[["userId","varchar",36],["username","varchar",24],["displayName","varchar",70],["bio","text"],["city","varchar",80],["interests","text"],["website","varchar",180],["avatarId","varchar",36],["coverId","varchar",36],["phone","varchar",30],["email","varchar",254],["pinnedPostId","varchar",36]],
 username_aliases:[["username","varchar",24],["userId","varchar",36],["createdAt","datetime"]],
 feed_events:[["userId","varchar",36],["eventType","varchar",20],["targetType","varchar",20],["targetId","varchar",36],["ownerId","varchar",36],["city","varchar",80],["topics","text"],["createdAt","datetime"]]
};
async function waitColumn(tableId,key){for(let i=0;i<40;i++){const c=await tables.getColumn({databaseId,tableId,key});if(c.status==="available")return;if(c.status==="failed")throw Error(c.error||key);await new Promise(r=>setTimeout(r,1500));}throw Error("Column timeout "+key);}
async function createColumn(tableId,[key,type,size]){const args={databaseId,tableId,key,required:type==="text"||key==="ownerType"||key==="active"||key==="username"||key==="sharedPostId"||key==="phone"||key==="email"||key==="pinnedPostId"?false:true};if(type==="varchar")await tables.createVarcharColumn({...args,size});else if(type==="text")await tables.createTextColumn(args);else if(type==="datetime")await tables.createDatetimeColumn(args);else if(type==="boolean")await tables.createBooleanColumn(args);await waitColumn(tableId,key);}
async function main(){for(const [tableId,cols] of Object.entries(definitions)){let table;try{table=await tables.getTable({databaseId,tableId});}catch{table=await tables.createTable({databaseId,tableId,name:"SANAD "+tableId.replace("social_",""),rowSecurity:true,permissions:[Permission.read(Role.any()),Permission.create(Role.users())]});}
await tables.updateTable({databaseId,tableId,name:table.name||"SANAD "+tableId,rowSecurity:true,permissions:[Permission.read(Role.any()),Permission.create(Role.users())]});
const existing=await tables.listColumns({databaseId,tableId,total:false}),keys=new Set(existing.columns.map(c=>c.key));for(const col of cols)if(!keys.has(col[0]))await createColumn(tableId,col);if(tableId==="social_posts"){await waitColumn(tableId,"sharedPostId");await tables.updateVarcharColumn({databaseId,tableId,key:"sharedPostId",size:36,required:false,xdefault:null});await waitColumn(tableId,"sharedPostId");}
}
const indexes=[["social_posts","ownerId_createdAt",["ownerId","createdAt"],"key"],["social_posts","sharedPostId_index",["sharedPostId"],"key"],["social_posts","owner_sharedPostId_index",["ownerId","sharedPostId"],"key"],["social_follows","follow_pair_unique",["ownerId","followerId"],"unique"],["social_reactions","reaction_unique_v2",["postId","userId"],"unique"],["social_comments","postId_createdAt",["postId","createdAt"],"key"],["username_aliases","username_alias_unique",["username"],"unique"],["username_aliases","username_alias_user",["userId"],"key"],["feed_events","userId_createdAt",["userId","createdAt"],"key"]];
for(const [tableId,key,columns,type] of indexes){const current=await tables.listIndexes({databaseId,tableId,total:false});const found=current.indexes.find(x=>x.$id===key||x.key===key);if(!found)try{await tables.createIndex({databaseId,tableId,key,type,columns,orders:columns.map(()=> "ASC")});}catch(e){if(e.code!==409)throw e;}else if(found.type!==type)throw Error("Index "+key+" exists with incorrect type "+found.type);}
try{const bucket=await storage.getBucket({bucketId:"sanad-social-media"});await storage.updateBucket({bucketId:"sanad-social-media",name:bucket.name||"SANAD Social Media",maximumFileSize:35*1024*1024,allowedFileExtensions:["jpg","jpeg","png","webp","gif","mp4","webm","mov"]});console.log("Social media bucket updated: 35 MiB maximum file size.");}catch{await storage.createBucket({bucketId:"sanad-social-media",name:"SANAD Social Media",fileSecurity:true,enabled:true,maximumFileSize:35*1024*1024,allowedFileExtensions:["jpg","jpeg","png","webp","gif","mp4","webm","mov"],permissions:[Permission.read(Role.any()),Permission.create(Role.users())]});}
// Repair any existing duplicate handles before enforcing the unique constraint.
const allProfiles=[];
let offset=0;
while(true){
 const page=await tables.listRows({databaseId,tableId:"user_profiles",queries:[Query.limit(100),Query.offset(offset)]});
 allProfiles.push(...page.rows);
 if(page.rows.length<100)break;
 offset+=100;
}
const seen=new Set();
for(const row of allProfiles){
 const current=String(row.username||"").trim().toLowerCase();
 let handle=current;
 if(!handle||seen.has(handle)){
  const seed=String(row.userId||row.$id).toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,12)||"member";
  const base=("member_"+seed).slice(0,24);
  handle=base;let n=1;
  while(seen.has(handle)){const suffix="_"+n++;handle=base.slice(0,24-suffix.length)+suffix;}
  await tables.updateRow({databaseId,tableId:"user_profiles",rowId:row.$id,data:{username:handle}});
 }
 seen.add(handle);
}
let profileIndex=(await tables.listIndexes({databaseId,tableId:"user_profiles",total:false})).indexes.find(x=>x.$id==="username_unique"||x.key==="username_unique");
if(profileIndex&&profileIndex.type!=="unique")throw Error("username_unique exists but is not a unique index.");
if(!profileIndex){
 await tables.createIndex({databaseId,tableId:"user_profiles",key:"username_unique",type:"unique",columns:["username"],orders:["ASC"]});
}
for(let attempt=0;attempt<60;attempt++){
 const indexes=(await tables.listIndexes({databaseId,tableId:"user_profiles",total:false})).indexes;
 profileIndex=indexes.find(x=>x.$id==="username_unique"||x.key==="username_unique");
 if(profileIndex?.status==="available")break;
 if(profileIndex?.status==="failed")throw Error("Unique username index failed: "+(profileIndex.error||"unknown error"));
 if(attempt===59)throw Error("Timed out waiting for unique username index.");
 await new Promise(r=>setTimeout(r,2000));
}
console.log("SANAD social spaces schema and media bucket are ready.");}
main().catch(e=>{console.error(e);process.exitCode=1;});

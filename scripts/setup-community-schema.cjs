const { Client, TablesDB, Permission, Role } = require("node-appwrite");

const endpoint=process.env.APPWRITE_ENDPOINT, projectId=process.env.APPWRITE_PROJECT_ID, apiKey=process.env.APPWRITE_API_KEY;
if(!endpoint||!projectId||!apiKey) throw new Error("Missing Appwrite setup environment variables.");
const client=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const tables=new TablesDB(client), databaseId="sanad";

const definitions={\n  user_presence:[[\"userId\",\"varchar\",36],[\"lastSeenAt\",\"datetime\"]],
  reports:[
    ["reporterId","varchar",36],["targetType","varchar",20],["targetId","varchar",36],
    ["targetOwnerId","varchar",36],["reason","varchar",40],["details","text"],["status","varchar",20],["createdAt","datetime"]
  ],
  user_blocks:[
    ["blockerId","varchar",36],["blockedId","varchar",36],["createdAt","datetime"]
  ],
  collaborations:[
    ["listingId","varchar",36],["listingTitle","varchar",160],["listingType","varchar",20],["requesterId","varchar",36],
    ["ownerId","varchar",36],["updatedBy","varchar",36],["requesterCompleted","boolean"],["ownerCompleted","boolean"],["status","varchar",24],["startedAt","datetime"],["updatedAt","datetime"],["completedAt","datetime"]
  ],
  reviews:[
    ["collaborationId","varchar",36],["reviewerId","varchar",36],["reviewedUserId","varchar",36],
    ["rating","integer"],["comment","text"],["createdAt","datetime"]
  ],
  notifications:[
    ["recipientId","varchar",36],["actorId","varchar",36],["type","varchar",32],
    ["title","varchar",140],["body","varchar",500],["targetType","varchar",24],
    ["targetId","varchar",36],["read","boolean"],["createdAt","datetime"]
  ]
};

async function waitColumn(tableId,key){
  for(let i=0;i<50;i++){const c=await tables.getColumn({databaseId,tableId,key});if(c.status==="available")return;if(c.status==="failed")throw Error(c.error||("Column failed: "+key));await new Promise(r=>setTimeout(r,1200));}
  throw Error("Column timeout: "+tableId+"."+key);
}
async function createColumn(tableId,[key,type,size]){
  const args={databaseId,tableId,key,required:!["completedAt","updatedBy","requesterCompleted","ownerCompleted","listingType"].includes(key)};
  if(type==="varchar")await tables.createVarcharColumn({...args,size});
  else if(type==="text")await tables.createTextColumn({...args,required:false});
  else if(type==="datetime")await tables.createDatetimeColumn(args);
  else if(type==="boolean")await tables.createBooleanColumn(args);
  else if(type==="integer")await tables.createIntegerColumn(args);
  await waitColumn(tableId,key);
}
async function ensureIndex(tableId,key,columns,type="key"){
  const current=await tables.listIndexes({databaseId,tableId,total:false});
  const found=current.indexes.find(x=>x.$id===key||x.key===key);
  if(found){if(found.type!==type)throw Error("Index type mismatch: "+tableId+"."+key);return;}
  try{await tables.createIndex({databaseId,tableId,key,type,columns,orders:columns.map(()=>"ASC")});}
  catch(e){if(e.code!==409&&e.type!=="index_already_exists")throw e;}
  for(let i=0;i<50;i++){const indexes=(await tables.listIndexes({databaseId,tableId,total:false})).indexes;const index=indexes.find(x=>x.$id===key||x.key===key);if(index?.status==="available")return;if(index?.status==="failed")throw Error(index.error||("Index failed: "+key));await new Promise(r=>setTimeout(r,1200));}
  throw Error("Index timeout: "+key);
}
async function main(){
 for(const [tableId,columns] of Object.entries(definitions)){
  let table;
  try{table=await tables.getTable({databaseId,tableId});}
  catch{table=await tables.createTable({databaseId,tableId,name:"SANAD "+tableId.replaceAll("_"," "),rowSecurity:true,permissions:tableId==="notifications"?[]:[Permission.create(Role.users())]});}
  const tablePermissions=tableId==="notifications"?[]:tableId==="user_presence"?[Permission.read(Role.any()),Permission.create(Role.users())]:[Permission.create(Role.users())];
  await tables.updateTable({databaseId,tableId,name:table.name||("SANAD "+tableId),rowSecurity:true,permissions:tablePermissions});
  const existing=await tables.listColumns({databaseId,tableId,total:false});
  const keys=new Set(existing.columns.map(c=>c.key));
  for(const column of columns)if(!keys.has(column[0])){console.log("Creating "+tableId+"."+column[0]);await createColumn(tableId,column);}
 }
 await ensureIndex("user_presence","user_presence_user_unique",["userId"],"unique");\n await ensureIndex("user_blocks","block_pair_unique",["blockerId","blockedId"],"unique");
 await ensureIndex("user_blocks","blocked_by_index",["blockedId"]);
 await ensureIndex("reports","reporter_target_index",["reporterId","targetType","targetId"]);
 await ensureIndex("collaborations","listing_index",["listingId"]);
 await ensureIndex("collaborations","requester_index",["requesterId"]);
 await ensureIndex("collaborations","owner_index",["ownerId"]);
 await ensureIndex("reviews","collaboration_reviewer_unique",["collaborationId","reviewerId"],"unique");
 await ensureIndex("reviews","reviewed_user_index",["reviewedUserId"]);
 await ensureIndex("notifications","recipient_created_index",["recipientId","createdAt"]);
 await ensureIndex("notifications","recipient_read_index",["recipientId","read"]);
 console.log("SANAD safety, collaboration, review and notification tables are ready.");
}
main().catch(e=>{console.error(e);process.exitCode=1;});

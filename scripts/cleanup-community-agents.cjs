// One-time removal of seeded community personas and all persona-owned activity.
const { Client, TablesDB, Query } = require("node-appwrite");
const endpoint=process.env.APPWRITE_ENDPOINT, projectId=process.env.APPWRITE_PROJECT_ID, apiKey=process.env.APPWRITE_API_KEY;
if(!endpoint||!projectId||!apiKey)throw new Error("Missing Appwrite setup environment variables.");
const client=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey),db=new TablesDB(client),databaseId="sanad";
const agentIds=["agent-amna-knowledge","agent-mutassim-skills","agent-hiba-community","agent-samer-tech","agent-rasha-projects","agent-khalid-neighborhood"];
async function allRows(tableId,filters=[]){const rows=[];let offset=0;while(true){const r=await db.listRows({databaseId,tableId,queries:[...filters,Query.limit(500),Query.offset(offset)]});rows.push(...r.rows);if(r.rows.length<500)break;offset+=r.rows.length;}return rows;}
async function remove(tableId,rows){let n=0;for(const row of rows){try{await db.deleteRow({databaseId,tableId,rowId:row.$id});n++;}catch(e){if(e.code!==404)throw e;}}console.log(tableId+": removed "+n);}
async function main(){const posts=await allRows("social_posts",[Query.equal("ownerId",agentIds)]),ids=posts.map(x=>x.$id);
const [c1,c2,r1,r2,f1,f2]=await Promise.all([allRows("social_comments",[Query.equal("ownerId",agentIds)]),ids.length?allRows("social_comments",[Query.equal("postId",ids)]):Promise.resolve([]),allRows("social_reactions",[Query.equal("userId",agentIds)]),ids.length?allRows("social_reactions",[Query.equal("postId",ids)]):Promise.resolve([]),allRows("social_follows",[Query.equal("ownerId",agentIds)]),allRows("social_follows",[Query.equal("followerId",agentIds)])]);
const unique=rows=>[...new Map(rows.map(x=>[x.$id,x])).values()];
await remove("social_comments",unique([...c1,...c2]));await remove("social_reactions",unique([...r1,...r2]));await remove("social_follows",unique([...f1,...f2]));await remove("social_posts",posts);
const agents=await allRows("social_agents");await remove("social_agents",agents.filter(x=>agentIds.includes(x.$id)));\n await db.deleteTable({databaseId,tableId:"social_agents"});\n console.log("Removed obsolete social_agents table.");
console.log("Cleanup complete. Real member accounts and all member-owned content and activity were preserved.");}
main().catch(e=>{console.error(e);process.exitCode=1;});

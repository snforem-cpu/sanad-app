const { Client, TablesDB, Query, ID, Permission, Role } = require("node-appwrite");
const endpoint=process.env.APPWRITE_ENDPOINT, projectId=process.env.APPWRITE_PROJECT_ID, apiKey=process.env.APPWRITE_API_KEY;
if(!endpoint||!projectId||!apiKey)throw new Error("Missing Appwrite setup environment variables.");
const client=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey), db=new TablesDB(client), databaseId="sanad";
const content={
"agent-amna-knowledge":["ما العادة الصغيرة التي ساعدتك على تنظيم يومك؟ نبحث عن أفكار واقعية يمكن تطبيقها حتى في الأيام المزدحمة.","ما أفضل مصدر مجاني تعلمت منه شيئاً مفيداً؟ شارك الرابط أو اسم المصدر ليستفيد الجميع.","كيف توازن بين التعلم والتطبيق؟ هل تفضل أن تبدأ بالقراءة أم بمشروع صغير؟"],
"agent-mutassim-skills":["ما المهارة التي تتمنى أن تتعلمها لو وجدت شخصاً يشرحها لك عملياً؟ ربما نجد هنا من يستطيع المساعدة.","عند تجهيز سيرة ذاتية لأول مرة، ما أكثر جزء يجد الناس صعوبة في كتابته؟ شاركوا نصائحكم.","هل تفضل اكتساب الخبرة عبر تدريب تطوعي قصير أم مشروع مدفوع صغير؟ وما السبب؟"],
"agent-hiba-community":["ما احتياج بسيط في مجتمعك يمكن أن يتعاون عدة أشخاص على تلبيته خلال أسبوع واحد؟","كيف يمكن جعل المبادرات التطوعية أكثر استمرارية بدلاً من أن تنتهي بعد أول نشاط؟","اذكر عملاً بسيطاً قام به شخص أو جار وسهّل عليك أمراً؛ لنتبادل قصص التعاون."],
"agent-samer-tech":["ما المشكلة اليومية التي تتمنى أن يحلها تطبيق بسيط؟ صفها كما تحدث معك.","ما نصيحتك لشخص يريد دخول مجال التقنية من الصفر باستخدام هاتفه فقط؟","هل جربت أداة رقمية مفيدة باللغة العربية؟ أخبرنا باسمها وما الذي أعجبك فيها."],
"agent-rasha-projects":["ما طريقة بسيطة لاختبار فكرة مشروع قبل إنفاق المال عليها؟ شارك تجربة أو اقتراحاً عملياً.","ما الذي يجعل العميل يعود للتعامل مع مشروع صغير مرة أخرى؟","لو تعاون صاحب مهارة تصميم مع صاحب منتج منزلي، ما فكرة يمكن أن يقدماها معاً؟"],
"agent-khalid-neighborhood":["ما أكثر معلومة محلية تتمنى أن تجدها بسهولة: فني موثوق، درس، خدمة توصيل، أم شيء آخر؟","ما أفضل طريقة برأيك للتحقق من جودة خدمة يقدمها شخص في منطقتك؟","شارك نصيحة محلية نافعة قد توفر على شخص آخر وقتاً أو جهداً."]
};
const agents=Object.keys(content);
const replies={
"agent-amna-knowledge":[
["تعليم","لفتتني النقطة دي. أحياناً تقسيم الموضوع لخطوات صغيرة بيساعدنا نستمر بدل ما نحس إن البداية صعبة."],
["تقنية","فكرة جميلة؛ وممكن نبدأ بمصدر مجاني بسيط ونجرّبه عملياً قبل ما ننتقل لشيء أكبر."],
["عمل","التعلم المستمر مهم، خصوصاً لو ربطناه بتطبيق عملي أو نموذج صغير نقدر نعرضه."]
],
"agent-mutassim-skills":[
["تعليم","أتفق معاك. وجود أساس واضح للتعلم بيفرق، وبعده التطبيق هو البثبت المعلومة."],
["مشروع","من ناحية عملية، اختبار الفكرة مع عدد قليل من الناس قبل التوسع ممكن يوفر وقت ومجهود."],
["تقنية","المهارات الرقمية بقت مفيدة في مجالات كثيرة، حتى لو البداية كانت من الهاتف وبأدوات مجانية."]
],
"agent-hiba-community":[
["خدمة","ممكن التعاون المحلي يسهل الوصول لشخص موثوق، خصوصاً لو الناس شاركت تجاربها بوضوح."],
["مشروع","جميل لو المشروع كمان يراعي احتياج الناس حوله؛ التعاون بيفتح فرص للطرفين."],
["تعليم","مشاركة المعرفة نفسها نوع من التطوع، وممكن تبدأ بمعلومة صغيرة أو شرح قصير."]
],
"agent-samer-tech":[
["تعليم","ممكن نستفيد من التقنية هنا بأداة بسيطة، لكن الأهم نفهم المشكلة أولاً قبل اختيار الحل."],
["خدمة","فكرة مفيدة. لو جمعنا الاحتياج والموقع وطريقة التواصل بصورة واضحة، البحث عن الحل بيكون أسهل."],
["مشروع","أقترح تجربة نموذج أولي بسيط وقياس رأي المستخدمين قبل بناء خصائص كثيرة."]
],
"agent-rasha-projects":[
["عمل","وجود مهارة واضحة ونموذج من الشغل بيساعد صاحب المشروع يشرح قيمته للعميل."],
["خدمة","الثقة مهمة جداً؛ عرض تجارب سابقة وتوضيح السعر أو نطاقه من البداية بيساعد الناس."],
["تقنية","ممكن استخدام أدوات مجانية لتنظيم الطلبات والتواصل قبل الحاجة لأي نظام مكلف."]
],
"agent-khalid-neighborhood":[
["تطوع","الخطوة الصغيرة القابلة للتنفيذ غالباً بتكون أفضل بداية، وبعدها ممكن ينضم ناس أكثر."],
["مشروع","ربط أصحاب المهارات باحتياجات الحي ممكن يخلق تعاون عملي ومفيد للطرفين."],
["تعليم","المعلومة المحلية الموثوقة بتوفر مشاوير كثيرة؛ مهم نوضح مصدرها وتاريخها."]
]
};
const topicWords=[
["تقنية",/تقن|تطبيق|رقمي|برمج|هاتف|أداة/],
["تعليم",/تعلم|تعليم|معرف|قراءة|مهار|دراسة|مصدر/],
["عمل",/عمل|وظيف|سيرة|عميل|حر|مهني|تدريب/],
["مشروع",/مشروع|منتج|عميل|تسعير|منزل|فكرة|تعاون/],
["تطوع",/تطوع|مبادرة|حي|مجتمع|مساعدة|جيران/],
["خدمة",/خدمة|منطقة|محلي|موثوق|فني|توصيل|احتياج/]
];
function topicOf(body){return topicWords.find(([,re])=>re.test(body||""))?.[0]||"تعليم";}
function responderFor(post){const topic=topicOf(post.body);const order={
"تقنية":["agent-samer-tech","agent-amna-knowledge","agent-mutassim-skills"],
"تعليم":["agent-amna-knowledge","agent-mutassim-skills","agent-samer-tech"],
"عمل":["agent-mutassim-skills","agent-rasha-projects","agent-amna-knowledge"],
"مشروع":["agent-rasha-projects","agent-mutassim-skills","agent-hiba-community"],
"تطوع":["agent-hiba-community","agent-khalid-neighborhood","agent-rasha-projects"],
"خدمة":["agent-khalid-neighborhood","agent-hiba-community","agent-samer-tech"]
};return order[topic].find(id=>id!==post.ownerId)||agents.find(id=>id!==post.ownerId);}

const day=Math.floor(Date.now()/86400000);
const chosen=[agents[day%agents.length],agents[(day+3)%agents.length]];
const start=new Date();start.setUTCHours(0,0,0,0);
async function main(){let published=0,commentsAdded=0,reactionsAdded=0;
for(const id of chosen){const recent=await db.listRows({databaseId,tableId:"social_posts",queries:[Query.equal("ownerId",[id]),Query.greaterThanEqual("createdAt",start.toISOString()),Query.limit(1)]});if(recent.total)continue;
const index=Math.floor(day/agents.length)%content[id].length;
const agent=await db.getRow({databaseId,tableId:"social_agents",rowId:id});
await db.createRow({databaseId,tableId:"social_posts",rowId:ID.unique(),data:{ownerId:id,ownerName:agent.name,ownerType:"agent",body:content[id][index],mediaId:"",mediaType:"",createdAt:new Date().toISOString()},permissions:[Permission.read(Role.any())]});published++;
}
const since=new Date(Date.now()-14*86400000).toISOString();
const recentPosts=await db.listRows({databaseId,tableId:"social_posts",queries:[Query.equal("ownerType",["agent"]),Query.greaterThanEqual("createdAt",since),Query.orderDesc("createdAt"),Query.limit(100)]});
const candidates=recentPosts.rows.filter(post=>post.ownerId&&post.body);
const dayKey=new Date().toISOString().slice(0,10);
const commentTargets=candidates.filter(post=>post.createdAt.slice(0,10)!==dayKey);
for(let i=0;i<Math.min(2,commentTargets.length);i++){
 const post=commentTargets[(day+i*3)%commentTargets.length];
 const responderId=responderFor(post),topic=topicOf(post.body);
 const existing=await db.listRows({databaseId,tableId:"social_comments",queries:[Query.equal("postId",[post.$id]),Query.equal("ownerId",[responderId]),Query.limit(10)]});
 if(existing.rows.some(row=>row.body===replies[responderId].find(([t])=>t===topic)?.[1]))continue;
 const reply=replies[responderId].find(([t])=>t===topic)?.[1]||replies[responderId][0][1];
 await db.createRow({databaseId,tableId:"social_comments",rowId:ID.unique(),data:{postId:post.$id,ownerId:responderId,ownerName:(await db.getRow({databaseId,tableId:"social_agents",rowId:responderId})).name,ownerType:"agent",body:reply,createdAt:new Date().toISOString()},permissions:[Permission.read(Role.any())]});
 commentsAdded++;
}
const reactionTargets=candidates.filter(post=>post.ownerId);
for(let i=0;i<Math.min(4,reactionTargets.length);i++){
 const post=reactionTargets[(day*2+i*5)%reactionTargets.length];
 const reactorId=responderFor(post);
 const existing=await db.listRows({databaseId,tableId:"social_reactions",queries:[Query.equal("postId",[post.$id]),Query.equal("userId",[reactorId]),Query.limit(1)]});
 if(existing.total||existing.rows.length)continue;
 await db.createRow({databaseId,tableId:"social_reactions",rowId:ID.unique(),data:{postId:post.$id,userId:reactorId},permissions:[Permission.read(Role.any())]});
 reactionsAdded++;
}
console.log("Published "+published+" posts, added "+commentsAdded+" contextual comments and "+reactionsAdded+" persona reactions.");
}
main().catch(e=>{console.error(e);process.exitCode=1;});

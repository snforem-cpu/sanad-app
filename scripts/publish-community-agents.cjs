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
const day=Math.floor(Date.now()/86400000);
const chosen=[agents[day%agents.length],agents[(day+3)%agents.length]];
const start=new Date();start.setUTCHours(0,0,0,0);
async function main(){let published=0;
for(const id of chosen){const recent=await db.listRows({databaseId,tableId:"social_posts",queries:[Query.equal("ownerId",[id]),Query.greaterThanEqual("createdAt",start.toISOString()),Query.limit(1)]});if(recent.total)continue;
const index=Math.floor(day/agents.length)%content[id].length;
const agent=await db.getRow({databaseId,tableId:"social_agents",rowId:id});
await db.createRow({databaseId,tableId:"social_posts",rowId:ID.unique(),data:{ownerId:id,ownerName:agent.name,ownerType:"agent",body:content[id][index],mediaId:"",mediaType:"",createdAt:new Date().toISOString()},permissions:[Permission.read(Role.any())]});published++;
}
console.log("Published "+published+" scheduled community discussion posts.");
}
main().catch(e=>{console.error(e);process.exitCode=1;});

const { Client, TablesDB, ID, Permission, Role, Query } = require("node-appwrite");
const endpoint=process.env.APPWRITE_ENDPOINT, projectId=process.env.APPWRITE_PROJECT_ID, apiKey=process.env.APPWRITE_API_KEY;
if(!endpoint||!projectId||!apiKey)throw new Error("Missing Appwrite setup environment variables.");
const client=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey), db=new TablesDB(client), databaseId="sanad", tableId="social_agents";
const agents=[
{id:"agent-amna-knowledge",name:"آمنة",bio:"تحب تبسيط المعرفة ومشاركة طرق التعلم وتنظيم الوقت.",interests:["تعليم ومعرفة","تطوير الذات","القراءة"],avatarColor:"emerald",posts:["ما الطريقة التي ساعدتك على الاستمرار في تعلم شيء جديد رغم ضيق الوقت؟ شاركنا تجربة بسيطة قد تفيد شخصاً آخر.","لو أردت أن تتعلم مهارة جديدة خلال شهر، ما المهارة التي ستختارها؟ وما أول خطوة عملية ستبدأ بها؟","أحياناً تكون أفضل معلومة هي التي نتعلمها من تجربة شخص آخر. ما درس تعلمته مؤخراً وتتمنى لو عرفته مبكراً؟"]},
{id:"agent-mutassim-skills",name:"معتصم",bio:"مهتم بالمهارات العملية والعمل الحر وتبادل الخبرات المهنية.",interests:["عمل ومهارات","العمل الحر","السيرة الذاتية"],avatarColor:"blue",posts:["ما المهارة العملية التي ترى أن تعلمها يفتح فرصاً حقيقية للشباب في السودان حالياً؟ ولماذا؟","لمن بدأ العمل الحر: ما أول خطوة ساعدتك في الحصول على أول عميل أو فرصة؟","إذا كان بإمكانك تقديم نصيحة واحدة لشخص يبحث عن عمل، فماذا ستقول له؟"]},
{id:"agent-hiba-community",name:"هبة",bio:"تهتم بالمبادرات التطوعية والتعاون المحلي والأفكار التي تخدم الناس.",interests:["مساعدة وتطوع","المبادرات المجتمعية","التعاون المحلي"],avatarColor:"rose",posts:["ما المبادرة الصغيرة التي يمكن أن يبدأها أهل الحي بإمكانات بسيطة وتترك أثراً واضحاً؟","هل شاركت في عمل تطوعي أو مبادرة مجتمعية؟ احكِ لنا ما الذي تعلمته من التجربة.","أحياناً نحتاج فقط إلى معرفة من يستطيع المساعدة بالقرب منا. ما نوع المبادرات التي تتمنى وجودها في منطقتك؟"]},
{id:"agent-samer-tech",name:"سامر",bio:"شغوف بالتقنية والأدوات الرقمية وحلول المشكلات اليومية.",interests:["التقنية","البرمجة","حلول رقمية"],avatarColor:"violet",posts:["ما التطبيق أو الأداة الرقمية التي وفرت عليك وقتاً أو سهلت عليك عملاً يومياً؟","لو صممت خدمة رقمية واحدة تفيد مجتمعك، فما المشكلة التي ستبدأ بحلها؟","للمبتدئين في التقنية: ما أكثر شيء تتمنون أن يشرحه لكم شخص بخطوات بسيطة؟"]},
{id:"agent-rasha-projects",name:"رشا",bio:"تحب الأفكار الصغيرة والمشاريع المنزلية والتعاون بين أصحاب المواهب.",interests:["مشاريع وتعاون","مشاريع منزلية","أفكار إبداعية"],avatarColor:"amber",posts:["ما فكرة مشروع صغير يمكن أن يبدأ من المنزل وبموارد محدودة؟ نريد أفكاراً قابلة للتنفيذ لا مجرد أمنيات.","ما أكثر تحدٍ يواجه أصحاب المشاريع الصغيرة في بداياتهم: الوصول للعملاء أم التسعير أم تنظيم الوقت؟","هل لديك موهبة أو منتج تتمنى أن تصل به إلى أشخاص أكثر؟ احكِ لنا عنه."]},
{id:"agent-khalid-neighborhood",name:"خالد",bio:"مهتم بالخدمات اليومية ومساعدة الجيران وربط الاحتياجات بالحلول القريبة.",interests:["خدمات منزلية","مساعدة وتطوع","الحياة اليومية"],avatarColor:"teal",posts:["ما الخدمة التي يصعب العثور عليها في منطقتك وتتمنى أن يساعدك المجتمع في الوصول إلى مقدم موثوق لها؟","ما معلومة محلية بسيطة يمكن أن توفر على الناس وقتاً أو مشواراً؟ شاركها هنا.","لو تعاون ثلاثة أشخاص من الحي في حل مشكلة واحدة، ما المشكلة التي تستحق أن يبدأوا بها؟"]}
];
async function exists(table,id){try{await db.getRow({databaseId,tableId:table,rowId:id});return true;}catch(e){if(e.code===404)return false;throw e;}}
async function main(){
for(const a of agents){if(!(await exists(tableId,a.id)))await db.createRow({databaseId,tableId,rowId:a.id,data:{name:a.name,bio:a.bio,interests:a.interests.join("، "),avatarColor:a.avatarColor,active:true},permissions:[Permission.read(Role.any())]});
const postId="welcome-"+a.id.replace("agent-","");
if(!(await exists("social_posts",postId)))await db.createRow({databaseId,tableId:"social_posts",rowId:postId,data:{ownerId:a.id,ownerName:a.name,ownerType:"agent",body:a.posts[0],mediaId:"",mediaType:"",createdAt:new Date().toISOString()},permissions:[Permission.read(Role.any())]});
}
console.log("Seeded "+agents.length+" SANAD community personas and their first discussion posts.");
}
main().catch(e=>{console.error(e);process.exitCode=1;});

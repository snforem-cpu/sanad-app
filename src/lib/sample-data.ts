import type { Listing } from "./matching";
export const sampleListings:Listing[]=[
{id:"s1",kind:"request",postType:"request",title:"أحتاج كهربائياً لإصلاح مولد",description:"إصلاح مولد منزلي والتأكد من التوصيلات.",category:"خدمات منزلية",skills:["كهرباء","صيانة مولدات"],city:"أم درمان",remote:false,availability:"هذا الأسبوع",terms:"بمقابل",createdAt:"اليوم"},
{id:"s2",kind:"offer",postType:"offer",title:"كهربائي وصيانة مولدات",description:"خبرة في صيانة المولدات والتوصيلات المنزلية.",category:"خدمات منزلية",skills:["كهرباء","صيانة مولدات"],city:"أم درمان",remote:false,availability:"هذا الأسبوع",terms:"بمقابل",createdAt:"اليوم"},
{id:"s3",kind:"offer",postType:"offer",title:"تصميم وإدارة صفحات التواصل",description:"تصميم منشورات وإدارة حسابات للمشاريع الصغيرة.",category:"عمل ومهارات",skills:["تصميم","تسويق رقمي"],city:"الخرطوم",remote:true,availability:"مرن",terms:"قابل للنقاش",createdAt:"أمس"},
{id:"s4",kind:"request",postType:"request",title:"أبحث عن مصمم لهوية مشروع صغير",description:"أحتاج شعاراً وهوية بصرية بسيطة.",category:"عمل ومهارات",skills:["تصميم","هوية بصرية"],city:"الخرطوم",remote:true,availability:"مرن",terms:"قابل للنقاش",createdAt:"أمس"},
{id:"s5",kind:"request",postType:"request",title:"مساعدة في الرياضيات للمرحلة الثانوية",description:"شرح ومراجعة دروس عن بعد.",category:"تعليم ومعرفة",skills:["رياضيات","تدريس"],city:"أم درمان",remote:true,availability:"مساءً",terms:"تطوع أو بمقابل",createdAt:"منذ يومين"}
];

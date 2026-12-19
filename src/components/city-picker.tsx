"use client";

import { useMemo, useState } from "react";

const SUDAN_CITIES = [
  "الخرطوم",
  "أم درمان",
  "الخرطوم بحري",
  "شرق النيل",
  "جبل أولياء",
  "أم بدة",
  "كرري",
  "أبو سعد",
  "سوبا",
  "الحاج يوسف",
  "بورتسودان",
  "كسلا",
  "القضارف",
  "ود مدني",
  "سنار",
  "الدمازين",
  "كوستي",
  "ربك",
  "الأبيض",
  "الفاشر",
  "نيالا",
  "الجنينة",
  "زالنجي",
  "الضعين",
  "كادوقلي",
  "الدلنج",
  "عطبرة",
  "الدامر",
  "شندي",
  "المتمة",
  "بربر",
  "أبو حمد",
  "حلفا",
  "وادي حلفا",
  "دنقلا",
  "مروي",
  "كريمة",
  "الدبة",
  "القولد",
  "العبيدية",
  "حلفا الجديدة",
  "خشم القربة",
  "رفاعة",
  "الحصاحيصا",
  "المناقل",
  "الكاملين",
  "الحاج عبد الله",
  "تمبول",
  "أبو قوتة",
  "سنجة",
  "الدندر",
  "السوكي",
  "أبو حجار",
  "أم روابة",
  "الرهد",
  "بارا",
  "سودري",
  "جبرة الشيخ",
  "أبو جبيهة",
  "تلودي",
  "أبو كرشولا",
  "لقاوة",
  "رشاد",
  "العباسية",
  "بابنوسة",
  "المجلد",
  "الفولة",
  "أبو زبد",
  "النهود",
  "ود بندة",
  "غبيش",
  "أبو جابرة",
  "عديلة",
  "أم دافوق",
  "كاس",
  "برام",
  "رهيد البردي",
  "تلس",
  "قريضة",
  "كبكابية",
  "كتم",
  "مليط",
  "الطينة",
  "أم كدادة",
  "كرينك",
  "فوربرنقا",
  "نيرتتي",
  "روكيرو",
  "أزوم",
  "اللعيت جار النبي",
  "أم درمان الجديدة",
  "القطينة",
  "الكوة",
  "ود النورة",
  "أبو حراز",
  "أبو عشر",
  "العيلفون",
  "ود الحداد",
  "أم القرى",
  "الحوش",
  "الدالي",
  "المزموم",
  "قيسان",
  "الكرمك",
  "الروصيرص",
  "ود الماحي",
  "أبو فروع",
  "أبو دليق",
  "أم ضوا بان",
  "ود حسونة",
  "الصباغ",
  "القلابات",
  "الفاو",
  "المفازة",
  "الشواك",
  "دوكة",
  "الحواتة",
  "باسندة",
  "تندلتي",
  "الدويم",
  "الجبلين",
  "السلام",
  "القرشي",
  "ود عشانا",
  "أم جر",
  "الطويشة",
  "سرف عمرة",
  "أم برو",
  "عد الفرسان",
  "هبيلا",
  "قدير",
  "العباسية تقلي",
  "كرتالا",
  "الميرم",
  "أبيي"
];

type Props = { value: string; onChange: (value: string) => void };

export default function CityPicker({ value, onChange }: Props) {
  const [search, setSearch] = useState(value === "أخرى" ? "" : value);
  const [focused, setFocused] = useState(false);
  const [custom, setCustom] = useState(value === "أخرى" || (!!value && !SUDAN_CITIES.includes(value)));

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("ar");
    return SUDAN_CITIES.filter((city) => !term || city.toLocaleLowerCase("ar").includes(term)).slice(0, 12);
  }, [search]);

  function choose(city: string) {
    if (city === "أخرى") {
      setCustom(true);
      setSearch("");
      onChange("");
      setFocused(false);
      return;
    }
    setCustom(false);
    setSearch(city);
    onChange(city);
    setFocused(false);
  }

  return (
    <div className="relative">
      <label className="block text-sm font-bold">المدينة أو المنطقة</label>
      {custom ? (
        <div className="mt-2">
          <input autoFocus value={value === "أخرى" ? "" : value} onChange={(e) => onChange(e.target.value)} placeholder="اكتب اسم مدينتك أو منطقتك" maxLength={80} className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-normal outline-none focus:border-emerald-400" />
          <button type="button" onClick={() => { setCustom(false); setSearch(""); onChange(""); setFocused(true); }} className="mt-2 text-xs font-bold text-sanad-700">العودة إلى قائمة المدن</button>
        </div>
      ) : (
        <>
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); onChange(""); setFocused(true); }}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 140)}
            placeholder="ابحث عن مدينتك..."
            autoComplete="off"
            className="mt-2 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-normal outline-none focus:border-emerald-400"
            aria-label="ابحث عن المدينة"
          />
          {focused && (
            <div className="absolute right-0 top-full z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
              {filtered.map((city) => (
                <button type="button" key={city} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(city)} className="block w-full rounded-lg px-3 py-2.5 text-right text-sm hover:bg-emerald-50">{city}</button>
              ))}
              {!filtered.length && <p className="px-3 py-3 text-xs text-slate-500">لا توجد مدينة مطابقة في القائمة.</p>}
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => choose("أخرى")} className="mt-1 block w-full rounded-lg border-t border-slate-100 px-3 py-3 text-right text-sm font-bold text-sanad-700 hover:bg-emerald-50">أخرى — اكتب اسم المدينة يدوياً</button>
            </div>
          )}
          <p className="mt-1 text-[11px] font-normal text-slate-400">اكتب للبحث، أو اختر «أخرى» إذا لم تجد مدينتك.</p>
        </>
      )}
    </div>
  );
}

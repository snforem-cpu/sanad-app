"use client";

import { useMemo, useState } from "react";

export const SUDAN_CITIES = [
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

type Props = { value: string; onChange: (value: string) => void; label?: string; hint?: string };

export default function CityPicker({ value, onChange, label = "المدينة أو المنطقة", hint = "اختر مدينتك من القائمة، أو اختر «أخرى» للكتابة اليدوية." }: Props) {
  const [custom, setCustom] = useState(value !== "" && !SUDAN_CITIES.includes(value));

  function selectCity(next: string) {
    if (next === "__other__") {
      setCustom(true);
      onChange("");
      return;
    }
    setCustom(false);
    onChange(next);
  }

  return (
    <div>
      <label className="block text-sm font-bold">{label}</label>
      {custom ? (
        <div className="mt-2">
          <input
            autoFocus
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="اكتب اسم مدينتك أو منطقتك"
            maxLength={80}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-normal outline-none focus:border-emerald-400"
          />
          <button
            type="button"
            onClick={() => { setCustom(false); onChange(""); }}
            className="mt-2 text-xs font-bold text-sanad-700"
          >
            العودة إلى قائمة المدن
          </button>
        </div>
      ) : (
        <>
          <select
            value={SUDAN_CITIES.includes(value) ? value : ""}
            onChange={(event) => selectCity(event.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-normal outline-none focus:border-emerald-400"
          >
            <option value="">اختر المدينة</option>
            {SUDAN_CITIES.map((city) => <option key={city} value={city}>{city}</option>)}
            <option value="__other__">أخرى — اكتب اسم المدينة يدوياً</option>
          </select>
          <p className="mt-1 text-[11px] font-normal text-slate-400">{hint}</p>
        </>
      )}
    </div>
  );
}

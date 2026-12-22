"use client";

import Link from "next/link";
import { useState } from "react";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

type Lang = "en" | "hi" | "gu";

interface AboutCopy {
  close: string;
  eyebrow: string;
  title: string;
  lead: string;
  worksWith: string;
  whoTitle: string;
  who: { role: string; desc: string }[];
  howTitle: string;
  steps: { num: string; title: string; desc: string }[];
  featuresTitle: string;
  features: { title: string; desc: string }[];
  demoTitle: string;
  demoDesc: string;
  ctaPrimary: string;
  ctaBack: string;
}

const COPY: Record<Lang, AboutCopy> = {
  en: {
    close: "Close ×",
    eyebrow: "About Ughrani · Guide",
    title: "Built for Indian Textile Traders.",
    lead: "Ughrani is a simple, phone-first collection and job-work assistant for small textile traders in Surat, Ahmedabad, Jetpur, and Bhilwara. Track long credit bills, broker follow-ups, katauti deductions, post-dated cheques, and mill challans in seconds.",
    worksWith: "Works alongside Tally · No GST filing · No payroll",
    whoTitle: "Who Can Use Ughrani",
    who: [
      {
        role: "Trader / Owner",
        desc: "See total stuck money, broken promises, daily morning digest, ageing, broker commissions, and full audit log. Only owners can void entries or change credit limits.",
      },
      {
        role: "Munim / Clerk",
        desc: "Quickly add bills, LR/bilty photos, payments, cheques, and mill receipts from a phone in under 15 seconds — with built-in safeguards against mistakes.",
      },
      {
        role: "Broker (Dalal)",
        desc: "Receive an expiring read-only Broker Portal link showing only assigned buyers' overdue bills and your own commission earned on collected cash.",
      },
      {
        role: "Job-Work Mills",
        desc: "Receive clear outward challans, shrinkage tracking, shortage calculations, and monthly mill statement PDFs with damage/shortage recoveries.",
      },
    ],
    howTitle: "How to Use Ughrani",
    steps: [
      {
        num: "01",
        title: "Add Parties & Opening Bills",
        desc: "Add buyers, brokers, and mills under Parties — or upload your Tally Sales/Receipts CSV under Tally Import to skip re-typing bills.",
      },
      {
        num: "02",
        title: "Follow the Daily Call List",
        desc: "Open Calls (/calls) each morning. Broken promises appear first, followed by 90+/60+ day overdue bills. Log calls in 10 seconds with Tomorrow / Monday / 7-day chips.",
      },
      {
        num: "03",
        title: "Send WhatsApp Reminders & Khata Links",
        desc: "Open any party profile to send polite reminders in English, Hindi, or Gujarati (disputed amounts excluded), download Khata PDF, or share an expiring web statement link.",
      },
      {
        num: "04",
        title: "Receive Payments & Katauti",
        desc: "Enter lump-sum receipts via RTGS/NEFT, UPI, Cash, or Angadia. Ughrani auto-allocates oldest bills first, records katauti deductions, and stores extra as advance.",
      },
      {
        num: "05",
        title: "Track Cheques & Disputes",
        desc: "Post-dated cheques do not reduce balances until cleared. Bounced PDCs stay in red alert until followed up. Disputed amounts are kept separate from collectible totals.",
      },
      {
        num: "06",
        title: "Manage Grey Cloth Job-Work",
        desc: "Create outward challans, attach LR/challan/damaged-cloth photos on your phone, record partial returns across multiple challans, and generate monthly mill statements.",
      },
    ],
    featuresTitle: "Key Highlights",
    features: [
      { title: "Exact Paise & Decimal Math", desc: "Money stored as integer paise, cloth meters as Decimal — never floats." },
      { title: "Financial Year Filter", desc: "Switch cleanly between FY 2026–27, 2025–26, and All Years (April–March)." },
      { title: "Global Quick Search", desc: "Press Ctrl+K (or tap Search) to jump to any party, bill #, LR #, or cheque #." },
      { title: "Safe & Auditable", desc: "Records are never hard-deleted; every void, override, and password change is logged." },
    ],
    demoTitle: "Try Demo Account",
    demoDesc: "Email: owner@shreelaxmitextiles.in · Password: OwnerPass#2026",
    ctaPrimary: "Open Ughrani / Sign In →",
    ctaBack: "Back to Home",
  },
  hi: {
    close: "बंद करें ×",
    eyebrow: "उघराणी के बारे में · मार्गदर्शिका",
    title: "भारतीय कपड़ा व्यापारियों के लिए बनाया गया।",
    lead: "उघराणी सूरत, अहमदाबाद, जेतपुर और भीलवाड़ा के छोटे कपड़ा व्यापारियों के लिए एक सरल, मोबाइल-फर्स्ट कलेक्शन और जॉब-वर्क सहायक है। लंबे क्रेडिट बिल, दलाल फॉलो-अप, कटौती, पीडीसी चेक और मिल चालान को कुछ सेकंड में संभालें।",
    worksWith: "Tally के साथ काम करता है · GST फाइलिंग नहीं · पेरोल नहीं",
    whoTitle: "उघराणी कौन उपयोग कर सकता है",
    who: [
      {
        role: "व्यापारी / मालिक",
        desc: "कुल अटका हुआ पैसा, टूटे वादे, मॉर्निंग डाइजेस्ट, एजिंग, दलाल कमीशन और ऑडिट लॉग देखें। केवल मालिक ही एंट्री वॉइड या क्रेडिट लिमिट बदल सकते हैं।",
      },
      {
        role: "मुनीम / क्लर्क",
        desc: "मोबाइल से 15 सेकंड में बिल, LR/बिल्टी फोटो, पेमेंट, चेक और मिल रसीद जोड़ें — गलतियों से बचाव के साथ।",
      },
      {
        role: "दलाल (ब्रोकर)",
        desc: "रीड-ओनली एक्सपायरिंग लिंक के ज़रिए केवल अपने खरीदारों के बकाया बिल और वसूल हुई राशि पर कमीशन देखें।",
      },
      {
        role: "जॉब-वर्क मिल",
        desc: "स्पष्ट चालान, श्रिंकेज और शॉर्टेज हिसाब, और कटौती सहित मासिक मिल स्टेटमेंट PDF प्राप्त करें।",
      },
    ],
    howTitle: "उघराणी का उपयोग कैसे करें",
    steps: [
      {
        num: "01",
        title: "पार्टियां और बिल जोड़ें",
        desc: "Parties में खरीदार, दलाल और मिल जोड़ें — या Tally Import से अपनी Tally CSV अपलोड करके बिल तुरंत लाएं।",
      },
      {
        num: "02",
        title: "रोज़ की कॉल लिस्ट देखें",
        desc: "सुबह Calls (/calls) खोलें। टूटे हुए वादे सबसे ऊपर दिखते हैं। कल / सोमवार / 7 दिन चिप्स के साथ 10 सेकंड में कॉल लॉग करें।",
      },
      {
        num: "03",
        title: "WhatsApp रिमाइंडर और खाता लिंक भेजें",
        desc: "पार्टी प्रोफ़ाइल से अंग्रेज़ी, हिंदी या गुजराती में रिमाइंडर भेजें (विवादित राशि अलग रखी जाती है), PDF डाउनलोड करें या एक्सपायरिंग खाता लिंक साझा करें।",
      },
      {
        num: "04",
        title: "पेमेंट और कटौती दर्ज करें",
        desc: "RTGS/NEFT, UPI, नकद या आंगड़िया से भुगतान जोड़ें। सबसे पुराने बिल पहले ऑटो-एलोकेट होते हैं और कटौती भी सही से दर्ज होती है।",
      },
      {
        num: "05",
        title: "चेक और विवाद ट्रैक करें",
        desc: "चेक क्लियर होने तक बैलेंस कम नहीं होता। बाउंस PDC पर फॉलो-अप होने तक लाल अलर्ट दिखता है।",
      },
      {
        num: "06",
        title: "ग्रे कपड़ा जॉब-वर्क संभालें",
        desc: "आउटवर्ड चालान बनाएं, मोबाइल से बिल्टी या खराब कपड़े की फोटो लगाएं, आंशिक आवक दर्ज करें और मासिक मिल स्टेटमेंट बनाएं।",
      },
    ],
    featuresTitle: "मुख्य विशेषताएं",
    features: [
      { title: "सटीक पैसा और मीटर गणना", desc: "रकम पैसे (integer) में और मीटर Decimal में स्टोर होते हैं।" },
      { title: "वित्त वर्ष फ़िल्टर", desc: "FY 2026–27, 2025–26 और सभी वर्षों (अप्रैल–मार्च) के बीच आसानी से बदलें।" },
      { title: "ग्लोबल क्विक सर्च", desc: "Ctrl+K दबाकर किसी भी पार्टी, बिल #, LR # या चेक # पर तुरंत जाएं।" },
      { title: "सुरक्षित और ऑडिटेबल", desc: "वित्तीय रिकॉर्ड कभी हार्ड-डिलीट नहीं होते; हर वॉइड और बदलाव ऑडिट लॉग में दर्ज होता है।" },
    ],
    demoTitle: "डेमो अकाउंट आज़माएं",
    demoDesc: "ईमेल: owner@shreelaxmitextiles.in · पासवर्ड: OwnerPass#2026",
    ctaPrimary: "उघराणी खोलें / साइन इन →",
    ctaBack: "होम पर लौटें",
  },
  gu: {
    close: "બંધ કરો ×",
    eyebrow: "ઉઘરાણી વિશે · માર્ગદર્શિકા",
    title: "ભારતીય કાપડ વેપારીઓ માટે બનાવેલ.",
    lead: "ઉઘરાણી સુરત, અમદાવાદ, જેતપુર અને ભીલવાડાના નાના કાપડ વેપારીઓ માટે સરળ, મોબાઇલ-ફર્સ્ટ ઉઘરાણી અને જોબ-વર્ક સહાયક છે. લાંબા ક્રેડિટ બિલ, દલાલ ફોલો-અપ, કપાત (કટૌતી), PDC ચેક અને મિલ ચલણ થોડી સેકંડમાં સંભાળો.",
    worksWith: "Tally સાથે કામ કરે છે · GST ફાઇલિંગ નથી · પેરોલ નથી",
    whoTitle: "ઉઘરાણી કોણ વાપરી શકે",
    who: [
      {
        role: "વેપારી / માલિક",
        desc: "કુલ અટકેલા પૈસા, તૂટેલા વચનો, મોર્નિંગ ડાયજેસ્ટ, એજિંગ, દલાલ કમિશન અને ઓડિટ લોગ જુઓ. માત્ર માલિક જ એન્ટ્રી વોઇડ અથવા ક્રેડિટ લિમિટ બદલી શકે.",
      },
      {
        role: "મુનીમ / ક્લાર્ક",
        desc: "ફોન પરથી 15 સેકંડમાં બિલ, LR/બિલ્ટી ફોટો, પેમેન્ટ, ચેક અને મિલ રસીદ ઉમેરો — ભૂલોથી બચાવ સાથે.",
      },
      {
        role: "દલાલ (બ્રોકર)",
        desc: "એક્સપાયર થતી રીડ-ઓન્લી લિંકથી માત્ર પોતાના ખરીદદારોના બાકી બિલ અને વસૂલાત પર મળેલું કમિશન જુઓ.",
      },
      {
        role: "જોબ-વર્ક મિલ",
        desc: "સ્પષ્ટ ચલણ, શ્રિંકેજ અને શોર્ટેજ ગણતરી, અને કપાત સાથે માસિક મિલ સ્ટેટમેન્ટ PDF મેળવો.",
      },
    ],
    howTitle: "ઉઘરાણીનો ઉપયોગ કેવી રીતે કરવો",
    steps: [
      {
        num: "01",
        title: "પાર્ટી અને બિલ ઉમેરો",
        desc: "Parties માં ખરીદદાર, દલાલ અને મિલ ઉમેરો — અથવા Tally Import દ્વારા CSV અપલોડ કરીને બિલ સીધા લાવો.",
      },
      {
        num: "02",
        title: "દરરોજની કોલ લિસ્ટ જુઓ",
        desc: "સવારે Calls (/calls) ખોલો. તૂટેલા વચનો સૌથી ઉપર દેખાય છે. આવતીકાલ / સોમવાર / 7 દિવસ ચિપ્સથી 10 સેકંડમાં કોલ લોગ કરો.",
      },
      {
        num: "03",
        title: "WhatsApp રિમાઇન્ડર અને ખાતા લિંક મોકલો",
        desc: "પાર્ટી પ્રોફાઇલમાંથી અંગ્રેજી, હિન્દી કે ગુજરાતીમાં રિમાઇન્ડર મોકલો (વિવાદિત રકમ અલગ રહે છે), PDF ડાઉનલોડ કરો કે ખાતા લિંક શેર કરો.",
      },
      {
        num: "04",
        title: "પેમેન્ટ અને કટૌતી નોંધો",
        desc: "RTGS/NEFT, UPI, રોકડ કે આંગડિયાથી પેમેન્ટ ઉમેરો. સૌથી જૂના બિલ પહેલા ઓટો-એલોકેટ થાય છે અને કટૌતી પણ નોંધાય છે.",
      },
      {
        num: "05",
        title: "ચેક અને વિવાદ ટ્રેક કરો",
        desc: "ચેક ક્લિયર થાય ત્યાં સુધી બેલેન્સ ઘટતું નથી. બાઉન્સ PDC પર ફોલો-અપ થાય ત્યાં સુધી લાલ એલર્ટ રહે છે.",
      },
      {
        num: "06",
        title: "ગ્રે કાપડ જોબ-વર્ક સંભાળો",
        desc: "આઉટવર્ડ ચલણ બનાવો, ફોનથી બિલ્ટી કે ખરાબ કાપડનો ફોટો જોડો, આંશિક આવક નોંધો અને માસિક મિલ સ્ટેટમેન્ટ બનાવો.",
      },
    ],
    featuresTitle: "મુખ્ય વિશેષતાઓ",
    features: [
      { title: "ચોક્કસ પૈસા અને મીટર ગણતરી", desc: "રકમ પૈસા (integer) માં અને મીટર Decimal માં સ્ટોર થાય છે." },
      { title: "નાણાકીય વર્ષ ફિલ્ટર", desc: "FY 2026–27, 2025–26 અને બધા વર્ષો (એપ્રિલ–માર્ચ) વચ્ચે સરળતાથી બદલો." },
      { title: "ગ્લોબલ ક્વિક સર્ચ", desc: "Ctrl+K દબાવી કોઈપણ પાર્ટી, બિલ #, LR # કે ચેક # પર તરત જાઓ." },
      { title: "સુરક્ષિત અને ઓડિટેબલ", desc: "નાણાકીય રેકોર્ડ ક્યારેય હાર્ડ-ડિલીટ થતા નથી; દરેક વોઇડ અને ફેરફાર ઓડિટ લોગમાં નોંધાય છે." },
    ],
    demoTitle: "ડેમો એકાઉન્ટ અજમાવો",
    demoDesc: "ઇમેઇલ: owner@shreelaxmitextiles.in · પાસવર્ડ: OwnerPass#2026",
    ctaPrimary: "ઉઘરાણી ખોલો / સાઇન ઇન →",
    ctaBack: "હોમ પર પાછા જાઓ",
  },
};

export default function AboutPage() {
  const [lang, setLang] = useState<Lang>("en");
  const c = COPY[lang];

  return (
    <div className="min-h-screen bg-paper text-ink">
      {/* Top Bar with Language Filter & Close Button */}
      <header className="sticky top-0 z-30 border-b border-rule bg-paper/90 px-4 py-3 backdrop-blur-md sm:px-8">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <Link
            href="/cliff-house.html"
            className="inline-flex items-center gap-2 text-ink transition-opacity hover:opacity-80"
          >
            <svg
              width="24"
              height="14"
              viewBox="0 0 26 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M1 9c3-5 5-5 8 0s5 5 8 0 5-5 8 0" />
            </svg>
            <span className="font-sans text-[15px] font-medium">Ughrani</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {/* Language Switcher */}
            <div
              role="group"
              aria-label="Select language"
              className="inline-flex rounded-full border border-rule bg-sheet p-0.5"
            >
              {(["en", "hi", "gu"] as Lang[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`h-[30px] rounded-full px-3 text-[11.5px] font-medium transition-colors ${
                    lang === code
                      ? "bg-cobalt text-[#15120F]"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {code === "en" ? "English" : code === "hi" ? "हिन्दी" : "ગુજરાતી"}
                </button>
              ))}
            </div>

            <div className="rounded-full border border-[rgba(242,238,232,0.14)] bg-[rgba(30,25,21,0.94)] px-1.5 py-0.5">
              <ThemeToggle />
            </div>

            <Link
              href="/cliff-house.html"
              className="inline-flex h-[34px] items-center rounded-full border border-rule bg-sheet px-3.5 text-[12.5px] font-medium text-ink transition-colors hover:border-cobalt hover:text-cobalt"
            >
              {c.close}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-10 px-4 py-8 sm:px-8 sm:py-12">
        {/* Hero */}
        <section className="space-y-4 border-b border-rule pb-8">
          <p className="micro-label text-cobalt">{c.eyebrow}</p>
          <h1 className="page-title max-w-3xl">{c.title}</h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-muted sm:text-[16px]">
            {c.lead}
          </p>
          <p className="inline-flex rounded-full border border-rule bg-sheet px-3.5 py-1.5 text-[12px] font-medium text-ink">
            {c.worksWith}
          </p>
        </section>

        {/* Who Can Use It */}
        <section className="space-y-4">
          <h2 className="micro-label text-muted">{c.whoTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {c.who.map((item) => (
              <div
                key={item.role}
                className="rounded-[14px] border border-rule bg-sheet p-5"
              >
                <h3 className="font-serif text-[22px] leading-tight text-ink">
                  {item.role}
                </h3>
                <p className="mt-2 text-[14px] leading-relaxed text-muted">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* How to Use */}
        <section className="space-y-4">
          <h2 className="micro-label text-muted">{c.howTitle}</h2>
          <div className="divide-y divide-rule overflow-hidden rounded-[14px] border border-rule bg-sheet">
            {c.steps.map((s) => (
              <div
                key={s.num}
                className="flex flex-col gap-2 p-5 sm:flex-row sm:items-start sm:gap-5"
              >
                <span className="inline-flex h-7 w-9 shrink-0 items-center justify-center rounded-md bg-cobalt text-[12px] font-semibold text-[#15120F]">
                  {s.num}
                </span>
                <div>
                  <h3 className="text-[16px] font-medium text-ink">{s.title}</h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-muted">
                    {s.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Key Highlights */}
        <section className="space-y-4">
          <h2 className="micro-label text-muted">{c.featuresTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {c.features.map((f) => (
              <div
                key={f.title}
                className="rounded-[14px] border border-rule bg-sheet p-4"
              >
                <p className="text-[15px] font-medium text-ink">{f.title}</p>
                <p className="mt-1 text-[13.5px] text-muted">{f.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Demo & CTA */}
        <section className="flex flex-col justify-between gap-4 rounded-[16px] border border-cobalt/50 bg-sheet p-6 sm:flex-row sm:items-center">
          <div>
            <p className="micro-label text-cobalt">{c.demoTitle}</p>
            <p className="mt-1 text-[14px] text-ink tabular-nums">{c.demoDesc}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/cliff-house.html"
              className="inline-flex h-[44px] items-center rounded-full border border-rule bg-paper px-4 text-[13.5px] font-medium text-ink hover:border-cobalt hover:text-cobalt"
            >
              {c.ctaBack}
            </Link>
            <Link
              href="/login"
              className="inline-flex h-[44px] items-center rounded-full bg-cobalt px-5 text-[13.5px] font-medium text-[#15120F] hover:opacity-90"
            >
              {c.ctaPrimary}
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}

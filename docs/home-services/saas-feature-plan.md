# Home Services SaaS Feature Plan

> เอกสารนี้เป็น documentation-only สำหรับวางแผน SaaS home services ในไทย
> เช่น ล้างแอร์ ช่างไฟ และช่างประปา โดยต่อยอดจาก
> [Home Services Research](./README.md) และ
> [Booking Slice #1](./booking-slice.md)

---

## 1. Executive Summary

เป้าหมายของ SaaS นี้คือ **ปิดงานให้เร็วที่สุด** ไม่ใช่ทำให้ลูกค้า
"กรอกฟอร์ม" เยอะขึ้น ระบบต้องพาลูกค้าจากแหล่งที่มาไปสู่การคุย ราคา นัดหมาย
จ่ายเงิน รีวิว และกลับมาใช้ซ้ำ โดยลดแรงเสียดทานให้มากที่สุด

หลักการออกแบบ:

- **LINE-first สำหรับตลาดไทย:** CTA หลักคือ Add LINE, Call Now, Book Online
  และค่อยเสริม Messenger / WhatsApp ตามช่องทางของร้าน
- **เก็บ attribution ตั้งแต่คลิกแรก:** UTM, GCLID, FBCLID, device, location,
  time และ referrer ต้องผูกกับ lead เพื่อวัดรายได้ต่อ campaign
- **ตอบเร็วและถามทีละข้อ:** LINE Rich Menu + guided intake ถาม service,
  จำนวนเครื่อง/จุดงาน, บ้านหรือคอนโด, พื้นที่, วันสะดวก
- **ทุก stage ต้องวัดผลได้:** Ads -> Landing Page -> LINE/Call -> Quotation
  -> Booked -> Completed -> Paid -> Review -> Repeat Customer
- **ต่อยอดจากของเดิม:** app ปัจจุบันมี catalog, place page, lead capture,
  booking slice สำหรับ Cleaning + AC cleaning และ Convex schema พื้นฐานแล้ว

---

## 2. MVP vs Later Scope

### MVP: ปิดงานได้ครบหนึ่ง loop

- Landing page / place page ที่เก็บ attribution อัตโนมัติ
- Service showcase: services, starting price, reviews, before/after photos,
  promotion, service area, FAQ, warranty
- CTA สำหรับไทย: Add LINE, Call Now, Book Online
- LINE Rich Menu + guided intake เพื่อสร้าง lead
- Quotation แบบ template ที่สรุป service, price, extras, promotion
- Booking + availability ต่อจาก `booking-slice.md`
- Confirmation ผ่าน LINE พร้อม booking ID, วันเวลา, ชื่อช่าง, เบอร์โทร
- Payment MVP: PromptPay QR และเงินสด
- Review request: Google / Facebook / internal
- Owner dashboard funnel และ KPI พื้นฐาน

### Later: เพิ่ม automation และ optimization

- AI FAQ ใน LINE + admin handoff ที่ฉลาดขึ้น
- Distance / travel-time-aware scheduling
- Dispatch เต็มรูปแบบ: route, ETA, on-the-way notification
- Transfer, card payment, refund, tax invoice
- Retention automation: เตือนล้างแอร์ทุก 6 เดือน + Book Again
- Advanced analytics: revenue per campaign, cohort repeat rate, response SLA
- Multi-merchant / franchise / multi-tenant SaaS

---

## 3. End-to-End Diagrams

### Customer Funnel

```mermaid
flowchart TD
    A["Discovery: Google Search, Maps, FB Ads, IG, TikTok, LINE VOOM, Referral, QR, SEO"] --> B["Landing Page"]
    B --> C["Auto capture: UTM, GCLID, FBCLID, device, location, time"]
    C --> D{"Primary CTA"}
    D -->|"Add LINE"| E["LINE OA + Rich Menu"]
    D -->|"Call Now"| F["Admin call"]
    D -->|"Book Online"| G["Booking page"]
    D -->|"Messenger / WhatsApp"| H["Chat channel"]
    E --> I["Guided intake: service, units, property type, area, date"]
    F --> I
    H --> I
    I --> J["Lead created"]
    J --> K["AI FAQ or admin handoff"]
    K --> L["Quotation: service, price, extras, promotion"]
    L -->|"Confirm"| M["Booking: date + time"]
    L -->|"Talk first"| K
    G --> M
    M --> N["Check availability, distance, travel time"]
    N --> O["LINE confirmation"]
    O --> P["Dispatch technician"]
    P --> Q["On-site work + before/after photos"]
    Q --> R["Payment + receipt"]
    R --> S["Review request"]
    S --> T["Retention reminder"]
    T -->|"Book Again"| M
```

### Merchant / Technician Operational Flow

```mermaid
flowchart LR
    A["New lead"] --> B["AI qualify / admin review"]
    B --> C["Build quotation"]
    C --> D["Customer confirms"]
    D --> E["Create booking"]
    E --> F["Assign technician"]
    F --> G["Route + ETA"]
    G --> H["Notify customer: on the way"]
    H --> I["Technician check-in"]
    I --> J["Before photos"]
    J --> K["Do the work"]
    K --> L["After photos"]
    L --> M["Collect payment"]
    M --> N["Receipt / tax invoice"]
    N --> O["Review request"]
    O --> P["Retention reminder"]
```

### Data Lifecycle

```mermaid
flowchart TD
    A["Ad click / referral / QR"] --> B["Attribution session"]
    B --> C["Lead"]
    C --> D["Contact"]
    D --> E["Conversation"]
    C --> F["Quote"]
    F --> G["Booking"]
    G --> H["Job"]
    H --> I["Payment"]
    H --> J["Review"]
    G --> K["Retention reminder"]
    K -->|"Book Again"| G
    C --> L["Dashboard metrics"]
    F --> L
    G --> L
    H --> L
    I --> L
    J --> L
```

### Owner Dashboard Funnel

```mermaid
flowchart LR
    A["Ads"] --> B["Landing Page"]
    B --> C["LINE / Call"]
    C --> D["Quotation"]
    D --> E["Booked"]
    E --> F["Completed"]
    F --> G["Paid"]
    G --> H["Review"]
    H --> I["Repeat Customer"]
    I -. "repeat rate" .-> E
```

---

## 4. Feature Categories

### 4.1 Customer-Facing Features

#### Feature: Landing Page + Auto Attribution

- **Problem solved:** ร้านไม่รู้ว่า lead มาจากช่องทางไหน ทำให้วัด ROI ของ ads
  และ referral ไม่ได้
- **User story:** ในฐานะลูกค้าที่คลิกจาก Facebook Ads ฉันเปิดหน้า landing แล้ว
  เห็นบริการ ราคา รีวิว และกด Add LINE ได้ทันที โดยระบบจำ source ของฉันเอง
- **Main flow:** เปิด URL -> อ่าน `utm_*`, `gclid`, `fbclid`, referrer, device,
  optional location, timestamp -> เก็บ session/cookie -> แนบไปกับ lead
- **Data needed:** `utmSource`, `utmMedium`, `utmCampaign`, `gclid`, `fbclid`,
  `device`, `location`, `referrer`, `landedAt`
- **UI/API/schema implications:** client attribution helper, Convex mutation สำหรับ
  capture หรือ attach attribution, ขยาย `leads.attribution`
- **Edge cases:** ไม่มี UTM ให้ใช้ `direct` หรือ `organic`; location denied ให้เก็บ
  `null`; ลูกค้าเปิดหลาย tab ต้องใช้ first-touch และ last-touch ให้ชัด
- **Acceptance criteria:** lead ที่สร้างจาก URL มี attribution ครบ และ direct visit
  ไม่ error
- **Suggested implementation tasks:** Attribution capture client, Landing page shell

#### Feature: Service Showcase

- **Problem solved:** ลูกค้าตัดสินใจช้าเพราะไม่เห็นราคา รีวิว รูปงานจริง หรือพื้นที่
  ให้บริการ
- **User story:** ในฐานะลูกค้า ฉันอยากเห็น service, starting price, reviews,
  before/after photos, promotion, FAQ, warranty ก่อนกดติดต่อ
- **Main flow:** Place page ดึงข้อมูล place + items + showcase sections แล้ว render
  sections ที่มีข้อมูล
- **Data needed:** services, starting price, gallery, before/after photos, reviews,
  promotion, service area, FAQ, warranty
- **UI/API/schema implications:** ต่อยอด `place-page.tsx`, `items`, `places`, และ
  UploadThing image pipeline ที่มีอยู่
- **Edge cases:** ไม่มีรีวิวให้ซ่อน section; ราคาเป็น quote-only ให้แสดง
  "เริ่มต้น" หรือ "ประเมินหลังส่งรูป"
- **Acceptance criteria:** place page แสดงข้อมูลตัดสินใจครบโดยไม่บังคับกรอก form
- **Suggested implementation tasks:** Landing page shell + service showcase

#### Feature: Thailand CTA Bar

- **Problem solved:** ลูกค้าไทยพร้อมคุยใน LINE/โทร มากกว่ากรอก web form
- **User story:** ในฐานะลูกค้า ฉันกด Add LINE หรือ Call Now ได้ทันทีจากมือถือ
- **Main flow:** CTA bar แสดง Add LINE, Call Now, Book Online, optional
  Messenger/WhatsApp -> แนบ attribution ref กับ deep link
- **Data needed:** LINE add-friend URL, phone, booking route, messenger URL,
  attribution ref token
- **UI/API/schema implications:** sticky CTA component, `tel:` link, LINE ref token,
  optional LIFF/deep link
- **Edge cases:** desktop ใช้ LINE web หรือ QR; call CTA บน desktop แสดงเบอร์แทน
- **Acceptance criteria:** ทุก CTA ไปปลายทางถูกและ attribution ไม่หาย
- **Suggested implementation tasks:** CTA bar + LINE deep link

### 4.2 Merchant / Admin Features

#### Feature: Lead Inbox + Qualification

- **Problem solved:** lead มาจากหลายช่องทาง ตอบช้า และไม่มี source/context
- **User story:** ในฐานะ admin ฉันเห็น lead ใหม่ทั้งหมดใน inbox เดียว พร้อม source,
  campaign, คำตอบเบื้องต้น และช่องทางติดต่อ
- **Main flow:** Lead เข้า LINE/call/form -> inbox -> admin qualify -> quote
- **Data needed:** leads, contacts, conversations, attribution, status, timestamps
- **UI/API/schema implications:** admin lead route, query by source/status/date,
  update lead status
- **Edge cases:** lead ซ้ำจากเบอร์/LINE เดิม; spam; ลูกค้าตอบไม่ครบ
- **Acceptance criteria:** lead ใหม่แสดงใน inbox พร้อม source และเปลี่ยน status ได้
- **Suggested implementation tasks:** Admin lead inbox

#### Feature: Quotation Builder

- **Problem solved:** เสนอราคาช้าและไม่เป็นมาตรฐาน
- **User story:** ในฐานะ admin ฉันสร้าง quote จาก service template, extras,
  promotion แล้วส่งเข้าหา LINE ลูกค้าได้
- **Main flow:** เลือก lead -> เลือก service/item -> line items + extras + promo
  -> calculate total -> send LINE -> customer confirm / talk first
- **Data needed:** quote line items, extras, promotion, total, status, expiresAt
- **UI/API/schema implications:** `quotes` table, admin quote builder UI,
  LINE flex message
- **Edge cases:** quote หมดอายุ; revise quote; ลูกค้าขอต่อรอง; service quote-only
- **Acceptance criteria:** quote total ถูกต้อง ส่ง LINE ได้ และ confirm แล้ว status
  เปลี่ยน
- **Suggested implementation tasks:** Quotation builder + LINE push

#### Feature: Payment, Receipt, and Tax Invoice

- **Problem solved:** หลังทำงานเสร็จ ร้านยังต้องตามยอดและออกเอกสารด้วยมือ ทำให้
  payment status ไม่ผูกกับ job completion และ dashboard revenue ไม่ตรง
- **User story:** ในฐานะ admin/ช่าง ฉันเก็บเงินด้วย PromptPay QR หรือเงินสดได้ทันที
  และออก receipt หรือ tax invoice เมื่อจำเป็น
- **Main flow:** job completed -> แสดงยอด -> เลือก PromptPay/cash/transfer/card
  -> mark paid -> issue receipt -> optional tax invoice -> trigger review
- **Data needed:** payment method, amount, status, receipt URL, tax invoice number,
  paidAt, bookingId, jobId
- **UI/API/schema implications:** `payments` table, PromptPay helper, payment UI ใน
  admin/technician flow, receipt/tax invoice document generator ใน phase ถัดไป
- **Edge cases:** ลูกค้าจ่ายบางส่วน; QR ยอดผิด; ขอใบกำกับภาษีหลังจ่าย; refund
- **Acceptance criteria:** paid job มี payment record, receipt record และ revenue
  เข้ dashboard ถูกต้อง
- **Suggested implementation tasks:** Payment (PromptPay + cash) + receipt

### 4.3 Technician Workflow Features

#### Feature: Dispatch + Assignment

- **Problem solved:** คิวช่างทับซ้อน เดินทางไกล และไม่มี ETA ชัดเจน
- **User story:** ในฐานะ admin ฉัน assign technician ให้ booking โดยเห็น availability,
  ระยะทาง และเวลาเดินทาง
- **Main flow:** booking confirmed -> suggest technician/team -> assign -> create job
  -> route/ETA -> notify customer
- **Data needed:** technician availability, booking location, job, route, ETA, status
- **UI/API/schema implications:** dispatch admin route, `jobs` table,
  availability query
- **Edge cases:** ไม่มีช่างว่าง; ช่างยกเลิก; location ไม่ชัด; traffic ทำ ETA เปลี่ยน
- **Acceptance criteria:** assign แล้วไม่ double-book และ job มี technician/status
- **Suggested implementation tasks:** Dispatch assignment

#### Feature: On-Site Execution

- **Problem solved:** ไม่มีหลักฐานงาน ทำให้ dispute เรื่องคุณภาพหรือขอบเขตงาน
- **User story:** ในฐานะช่าง ฉัน check-in ถ่ายรูปก่อน ทำงาน ถ่ายรูปหลัง และ mark done
- **Main flow:** tech เปิด job -> check-in -> upload before photos -> working ->
  upload after photos -> complete
- **Data needed:** checkInAt, geo, beforePhotos, afterPhotos, completedAt, job status
- **UI/API/schema implications:** mobile technician page, UploadThing reuse,
  `jobs` mutations
- **Edge cases:** ไม่มี internet หน้างาน; ลืมถ่ายรูปก่อน; รูปใหญ่เกิน limit
- **Acceptance criteria:** job completed ต้องมี check-in และ before/after photos
- **Suggested implementation tasks:** On-site job execution

### 4.4 Automation / LINE Features

#### Feature: Rich Menu + Guided Intake

- **Problem solved:** form ยาวทำให้ลูกค้าหลุดก่อนส่งข้อมูล
- **User story:** ในฐานะลูกค้าใน LINE ฉันถูกถามทีละข้อสั้น ๆ แล้วระบบสร้าง lead ให้
- **Main flow:** add friend -> Rich Menu -> choose service -> bot asks service,
  units, property type, area, date -> create lead + conversation
- **Data needed:** lineUserId, currentStep, answers, messages, leadId
- **UI/API/schema implications:** LINE webhook route, conversation state machine,
  lead creation mutation
- **Edge cases:** ลูกค้าตอบนอก flow; ตอบไม่ครบ; ส่งรูปแทนข้อความ; admin takeover
- **Acceptance criteria:** guided intake จบแล้วมี lead พร้อมคำตอบหลัก 5 ข้อ
- **Suggested implementation tasks:** LINE webhook + guided intake

#### Feature: AI FAQ + Admin Handoff

- **Problem solved:** คำถามซ้ำ ๆ กินเวลาทีม admin และทำให้ response time ช้า
- **User story:** ในฐานะลูกค้า ฉันถามเรื่องราคา พื้นที่ให้บริการ หรือ warranty แล้วได้
  คำตอบทันที ถ้าซับซ้อนค่อยต่อ admin
- **Main flow:** message inbound -> intent classify -> FAQ answer หรือ handoff flag
  -> notify admin
- **Data needed:** FAQ knowledge base, conversation messages, handoff flag,
  confidence score
- **UI/API/schema implications:** Convex action / server function สำหรับ LLM,
  admin notification
- **Edge cases:** AI ไม่มั่นใจ; คำถามเรื่องราคาเฉพาะเคส; ข้อมูลอ่อนไหว
- **Acceptance criteria:** FAQ ตอบอัตโนมัติ และคำถามนอก scope สร้าง handoff
- **Suggested implementation tasks:** AI FAQ + handoff

#### Feature: Booking Confirmation + Reschedule

- **Problem solved:** ลูกค้าลืมนัดหรือเลื่อนนัดผ่านแชท manual ทำให้ข้อมูลไม่ตรง
- **User story:** ในฐานะลูกค้า ฉันได้รับ LINE confirmation พร้อมปุ่มเลื่อนนัด
- **Main flow:** booking confirmed -> push LINE flex message -> customer taps
  reschedule -> choose new slot -> update booking
- **Data needed:** booking ID, scheduled date/time, technician name, phone,
  reschedule token
- **UI/API/schema implications:** LINE flex message, reschedule route,
  booking update mutation
- **Edge cases:** เลื่อนนัดชน slot; เลื่อนกระชั้นชิด; technician เปลี่ยน
- **Acceptance criteria:** confirmation ส่งครบ field และ reschedule update ได้จริง
- **Suggested implementation tasks:** Booking + availability + confirmation push

#### Feature: Review Collection

- **Problem solved:** ร้านจำนวนมากทำงานเสร็จแล้วไม่ได้ขอรีวิวทันที ทำให้ social proof
  ไม่โต ทั้งที่รีวิวช่วย conversion ใน landing page
- **User story:** ในฐานะลูกค้า หลังจ่ายเงินเสร็จ ฉันได้รับ LINE พร้อมปุ่มรีวิว
  Google, Facebook หรือรีวิวในระบบ
- **Main flow:** payment paid -> push review request -> customer chooses channel
  -> internal review stores rating/comment หรือ external link opens Google/Facebook
- **Data needed:** review channel, rating, comment, token, sentAt, submittedAt,
  linked job/contact
- **UI/API/schema implications:** `reviews` table, review token route, LINE push,
  place page review section
- **Edge cases:** ลูกค้าไม่กดรีวิว; token หมดอายุ; รีวิวต่ำต้องแจ้ง admin ก่อนขอ
  public review ใน phase ถัดไป
- **Acceptance criteria:** paid job ส่ง review request ได้ และ internal review
  ถูกบันทึกกับ job/contact
- **Suggested implementation tasks:** Review request

#### Feature: Retention Reminder + Book Again

- **Problem solved:** ร้านสูญเสียรายได้ซ้ำ เพราะไม่มีระบบเตือนลูกค้าที่ควรกลับมา
  เช่น ล้างแอร์ทุก 6 เดือน
- **User story:** ในฐานะลูกค้า ฉันได้รับ LINE เตือนว่า "ถึงเวลาล้างแอร์แล้วครับ"
  และกด Book Again เพื่อเลือกวันเวลาใหม่ได้ทันที
- **Main flow:** job completed -> schedule reminder by service interval -> cron sends
  LINE reminder -> customer taps Book Again -> prefilled booking flow
- **Data needed:** service interval, dueAt, reminder status, bookAgainUrl,
  convertedBookingId
- **UI/API/schema implications:** `retentionReminders` table, Convex cron,
  LINE push, book-again route with token
- **Edge cases:** ลูกค้า opt-out; reminder ซ้ำ; contact ไม่มี LINE; service interval
  ต่างกันตามประเภทงาน
- **Acceptance criteria:** reminder ถูกสร้างหลัง job completed และกด Book Again แล้ว
  สร้าง booking ใหม่ที่ผูกกับ reminder เดิมได้
- **Suggested implementation tasks:** Retention reminders + Book Again

### 4.5 Analytics / KPI Features

#### Feature: Owner Dashboard Funnel

- **Problem solved:** เจ้าของร้านไม่รู้ว่า funnel รั่วตรงไหน
- **User story:** ในฐานะเจ้าของกิจการ ฉันเห็นจำนวนและ conversion ของทุก stage:
  Ads -> Landing -> LINE/Call -> Quote -> Booked -> Completed -> Paid -> Review
  -> Repeat
- **Main flow:** aggregate data by date/source/campaign -> render funnel chart
- **Data needed:** leads, conversations, quotes, bookings, jobs, payments, reviews,
  retention conversions
- **UI/API/schema implications:** dashboard route, aggregate query or rollup table
- **Edge cases:** ไม่มีข้อมูลในช่วงเวลา; timezone Asia/Bangkok; partial payments
- **Acceptance criteria:** funnel แสดง count และ conversion % ถูกต้องตาม filter
- **Suggested implementation tasks:** Dashboard funnel

#### Feature: KPI Metrics

- **Problem solved:** ตัดสินใจเรื่อง ads, staffing, และ retention โดยไม่มีตัวเลข
- **User story:** ในฐานะเจ้าของ ฉันเห็น leads, source breakdown, conversion rate,
  average job value, revenue per campaign, new vs returning, repeat rate,
  average response time
- **Main flow:** join attribution -> funnel -> payments -> contacts -> conversations
  แล้วคำนวณ KPI cards/table
- **Data needed:** attribution, payment amount, contact booking count, timestamps
- **UI/API/schema implications:** KPI cards, source/campaign table, date filter
- **Edge cases:** campaign มี lead แต่ยังไม่มี paid revenue; response time pending
- **Acceptance criteria:** KPI ทั้ง 8 ตัวแสดงค่าและ filter ได้
- **Suggested implementation tasks:** KPI metrics

### 4.6 Platform / Data Infrastructure Features

#### Feature: Core Data Model

- **Problem solved:** ถ้าไม่มี entity กลาง จะเชื่อม ad click ถึง repeat customer ไม่ได้
- **User story:** ในฐานะ engineer ฉันมี schema ที่เชื่อม lead -> contact -> quote
  -> booking -> job -> payment -> review -> retention
- **Main flow:** ขยาย schema เดิมจาก `places/items/leads/bookings` ไปสู่ funnel เต็ม
- **Data needed:** ดู Proposed Data Concepts
- **UI/API/schema implications:** Convex schema + indexes + backward compatibility
  กับ booking slice
- **Edge cases:** migration จาก lead/booking เดิม; duplicate contacts; optional fields
- **Acceptance criteria:** schema deploy ได้ และ query relationship ได้ครบ
- **Suggested implementation tasks:** Schema foundation

#### Feature: Integration Layer

- **Problem solved:** LINE, PromptPay, UploadThing กระจายหลายที่ ทำให้ทดสอบยาก
- **User story:** ในฐานะ engineer ฉันมี wrapper กลางสำหรับ LINE Messaging API,
  PromptPay QR และ UploadThing
- **Main flow:** env config -> helper modules -> route/mutation เรียกใช้ร่วมกัน
- **Data needed:** LINE tokens, PromptPay ID, UploadThing token
- **UI/API/schema implications:** `lib/line.ts`, `lib/promptpay.ts`, existing
  uploadthing route
- **Edge cases:** token หมดอายุ; LINE push fail; QR format ผิด
- **Acceptance criteria:** ส่ง LINE test message ได้ และ PromptPay QR scan ได้
- **Suggested implementation tasks:** Integration layer

---

## 5. Proposed Data Concepts / Interfaces

> รูปแบบ conceptual เท่านั้น ตอน implement ให้แปลงเป็น Convex `defineTable`
> และคง compatibility กับ schema เดิมจาก `booking-slice.md`

```ts
interface Lead {
  contactId?: Id;
  itemId?: Id;
  channel: "line" | "form" | "call" | "messenger" | "whatsapp" | "qr";
  status: "new" | "qualified" | "quoted" | "booked" | "lost";
  answers: {
    service?: string;
    units?: number;
    propertyType?: "house" | "condo" | "shop" | "other";
    area?: string;
    preferredDate?: string;
  };
  attribution: {
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    gclid?: string;
    fbclid?: string;
    device?: string;
    location?: string;
    referrer?: string;
    landedAt: number;
  };
  createdAt: number;
}

interface Contact {
  lineUserId?: string;
  phone?: string;
  name?: string;
  firstSeenAt: number;
  bookingCount: number;
  lastBookingAt?: number;
}

interface Conversation {
  contactId: Id;
  channel: "line" | "messenger" | "whatsapp";
  currentStep?: string;
  handoff: boolean;
  firstInboundAt?: number;
  firstReplyAt?: number;
  messages: Array<{
    role: "user" | "bot" | "admin";
    text: string;
    at: number;
  }>;
}

interface Quote {
  leadId: Id;
  contactId: Id;
  lineItems: Array<{ label: string; qty: number; unitPrice: number }>;
  extras?: Array<{ label: string; price: number }>;
  promotion?: { label: string; discount: number };
  subtotal: number;
  total: number;
  status: "draft" | "sent" | "confirmed" | "declined" | "expired";
  expiresAt?: number;
  createdAt: number;
}

interface Booking {
  quoteId?: Id;
  contactId: Id;
  itemId: Id;
  scheduledDate: string;
  scheduledTime: string;
  technicianId?: Id;
  status: "pending" | "confirmed" | "rescheduled" | "cancelled" | "completed";
  createdAt: number;
}

interface Job {
  bookingId: Id;
  technicianId?: Id;
  route?: string;
  eta?: number;
  status: "assigned" | "on_the_way" | "checked_in" | "working" | "completed";
  checkInAt?: number;
  completedAt?: number;
  beforePhotos: string[];
  afterPhotos: string[];
}

interface Payment {
  jobId: Id;
  bookingId: Id;
  method: "promptpay" | "cash" | "transfer" | "card";
  amount: number;
  status: "pending" | "paid" | "refunded";
  receiptUrl?: string;
  taxInvoiceNo?: string;
  paidAt?: number;
}

interface Review {
  jobId: Id;
  contactId: Id;
  channel: "google" | "facebook" | "internal";
  rating?: number;
  comment?: string;
  createdAt: number;
}

interface RetentionReminder {
  contactId: Id;
  itemId: Id;
  dueAt: number;
  channel: "line";
  status: "scheduled" | "sent" | "converted" | "dismissed";
  bookAgainUrl: string;
}

interface DashboardMetric {
  period: string;
  source?: string;
  campaign?: string;
  leads: number;
  quotes: number;
  booked: number;
  completed: number;
  paid: number;
  reviews: number;
  repeatCustomers: number;
  revenue: number;
  avgJobValue: number;
  newCustomers: number;
  returningCustomers: number;
  repeatRate: number;
  avgResponseTimeSec: number;
}
```

---

## 6. Implementation Tasks

ทุก task ด้านล่างตั้งใจให้ **หนึ่ง agent ทำได้** โดยไม่ต้องตัดสินใจ product scope
เพิ่มเอง

### Group 1: Data Foundation

### Task: Schema foundation

Owner: Agent
Category: Platform
Goal: ขยาย Convex schema ให้ครอบคลุม funnel ตั้งแต่ lead ถึง repeat customer โดยไม่ทำลาย booking slice เดิม
Files likely touched:
- `convex/schema.ts`
- `convex/marketplace.ts`
Work:
- เพิ่ม tables: `contacts`, `conversations`, `quotes`, `jobs`, `payments`, `reviews`, `retentionReminders`, `dashboardMetrics`
- ขยาย `leads` ให้รองรับ attribution, answers, channel, status ใหม่แบบ backward-compatible
- เพิ่ม optional `contactId` และ `quoteId` ให้ `bookings`
- เพิ่ม indexes: by source/campaign/status/contact/date ตาม query ที่ dashboard และ inbox ต้องใช้
Acceptance criteria:
- Convex typecheck ผ่าน
- query ความสัมพันธ์ lead -> quote -> booking -> job ได้
- lead/booking เดิมยังอ่านได้
Dependencies:
- Existing `booking-slice.md`
Out of scope:
- ไม่สร้าง UI หรือ workflow mutation ของ feature อื่น

### Task: Integration layer

Owner: Agent
Category: Platform
Goal: สร้าง helper กลางสำหรับ LINE, PromptPay และ UploadThing เพื่อให้ feature อื่นเรียกใช้เหมือนกัน
Files likely touched:
- `src/lib/line.ts`
- `src/lib/promptpay.ts`
- `src/app/api/uploadthing/*`
- `.env.local.example`
Work:
- เพิ่ม LINE Messaging API wrapper สำหรับ reply/push/flex message
- เพิ่ม PromptPay QR payload generator
- ตรวจ existing UploadThing setup และ document env vars
- เพิ่ม error shape กลางสำหรับ integration failures
Acceptance criteria:
- ส่ง LINE test message ได้จาก helper
- สร้าง PromptPay QR payload ที่ banking app อ่านยอดได้
- env vars ถูก document ชัดเจน
Dependencies:
- Schema foundation
Out of scope:
- ไม่ implement LINE webhook flow หรือ payment UI

### Group 2: Lead Attribution and Capture

### Task: Attribution capture client

Owner: Agent
Category: Customer
Goal: เก็บ UTM/GCLID/FBCLID/device/location/time ตั้งแต่ landing page และแนบกับ lead
Files likely touched:
- `src/lib/attribution.ts`
- `src/components/marketplace/catalog-page.tsx`
- `src/components/marketplace/place-page.tsx`
- `convex/marketplace.ts`
Work:
- อ่าน query params: `utm_source`, `utm_medium`, `utm_campaign`, `gclid`, `fbclid`
- เก็บ first-touch และ last-touch ใน session/cookie
- แนบ attribution เข้า lead เมื่อสร้าง lead หรือ booking
- fallback source เป็น `direct` หรือ `organic` เมื่อไม่มี UTM
Acceptance criteria:
- เปิด URL พร้อม UTM แล้ว lead ที่สร้างมี attribution
- direct visit สร้าง lead ได้โดยไม่ error
- attribution ไม่หายเมื่อกด Add LINE หรือ Book Online
Dependencies:
- Schema foundation
Out of scope:
- ไม่สร้าง dashboard analytics

### Task: Admin lead inbox

Owner: Agent
Category: Merchant
Goal: ให้ admin เห็น lead ทุกช่องทางพร้อม source, campaign, answers และ status
Files likely touched:
- `src/app/admin/leads/page.tsx`
- `convex/leads.ts`
- `src/components/ui/*`
Work:
- สร้าง admin lead list พร้อม filter by status/source/campaign/date
- แสดง answers จาก LINE guided intake และ attribution
- เพิ่ม action เปลี่ยน status: new, qualified, quoted, booked, lost
- แสดง duplicate hint จาก phone/LINE user
Acceptance criteria:
- lead ใหม่แสดงใน inbox
- filter ทำงาน
- เปลี่ยน status แล้ว persist
Dependencies:
- Schema foundation
- Attribution capture client
Out of scope:
- ไม่สร้าง quotation builder

### Group 3: Landing / Contact Conversion

### Task: Landing page shell + service showcase

Owner: Agent
Category: Customer
Goal: ทำหน้า landing/place page ให้ตอบคำถามซื้อบริการได้ทันที: service, price, review, before/after, area, FAQ, warranty
Files likely touched:
- `src/components/marketplace/place-page.tsx`
- `src/components/marketplace/catalog-page.tsx`
- `src/lib/demo-data.ts`
Work:
- เพิ่ม sections: pricing, reviews, before/after, promotion, service area, FAQ, warranty
- ซ่อน section ที่ไม่มีข้อมูล
- ใช้ UploadThing URLs สำหรับ before/after photos
- ให้ content สอดคล้องกับ AC cleaning, electrical, plumbing
Acceptance criteria:
- ลูกค้าเห็นราคาเริ่มต้น รีวิว รูปงาน และ service area ก่อน CTA
- ไม่มี empty section ใน demo mode
Dependencies:
- Schema foundation
Out of scope:
- ไม่ implement LINE webhook หรือ attribution

### Task: CTA bar + LINE deep link

Owner: Agent
Category: Customer
Goal: เพิ่ม CTA หลักสำหรับไทย: Add LINE, Call Now, Book Online, optional Messenger/WhatsApp พร้อม attribution ref
Files likely touched:
- `src/components/marketplace/cta-bar.tsx`
- `src/components/marketplace/place-page.tsx`
- `src/lib/attribution.ts`
Work:
- สร้าง sticky CTA bar responsive สำหรับ mobile/desktop
- Add LINE URL ต้องแนบ ref token ที่ map กลับ attribution/lead ได้
- Call Now ใช้ `tel:` บน mobile และแสดงเบอร์บน desktop
- Book Online scroll/link ไป booking panel
Acceptance criteria:
- ทุก CTA ไปปลายทางถูก
- ref token ถูกสร้างและเก็บไว้สำหรับ LINE follow-up
Dependencies:
- Attribution capture client
Out of scope:
- ไม่ implement LINE webhook

### Group 4: Quotation and Booking

### Task: LINE webhook + guided intake

Owner: Agent
Category: Automation
Goal: รับ LINE events แล้วถามทีละข้อจนสร้าง lead พร้อม answers และ conversation state
Files likely touched:
- `src/app/api/line/webhook/route.ts`
- `convex/conversations.ts`
- `convex/leads.ts`
- `src/lib/line.ts`
Work:
- Verify LINE signature
- สร้าง/อัปเดต contact จาก `lineUserId`
- Implement state machine: service -> units -> propertyType -> area -> preferredDate
- สร้าง lead เมื่อได้ข้อมูลขั้นต่ำ
- เก็บ partial lead ถ้าลูกค้าหยุดกลางทาง
Acceptance criteria:
- LINE guided intake จบแล้วได้ lead ที่มีคำตอบหลักครบ
- conversation currentStep ถูกต้อง
- attribution ref จาก Add LINE ผูกกับ lead ได้
Dependencies:
- Integration layer
- Schema foundation
- CTA bar + LINE deep link
Out of scope:
- ไม่ implement AI FAQ

### Task: Quotation builder + LINE push

Owner: Agent
Category: Merchant
Goal: ให้ admin สร้าง quote จาก lead แล้วส่งเข้า LINE ให้ลูกค้า confirm หรือขอคุยก่อน
Files likely touched:
- `src/app/admin/quotes/*`
- `convex/quotes.ts`
- `src/lib/line.ts`
Work:
- สร้าง quote builder UI: service, qty, extras, promotion, total
- เพิ่ม mutations: create draft, send, confirm, decline, expire
- ส่ง LINE flex message พร้อม summary, total, confirm button, talk-to-admin button
- เมื่อ confirm ให้ trigger booking flow
Acceptance criteria:
- quote total ถูกต้อง
- LINE message ส่งได้
- customer confirm แล้ว quote status เป็น confirmed
Dependencies:
- LINE webhook + guided intake
- Integration layer
Out of scope:
- ไม่ implement dispatch หรือ payment

### Task: Booking + availability + confirmation push

Owner: Agent
Category: Customer
Goal: ให้ลูกค้าเลือกวันเวลา ตรวจ availability และได้รับ LINE confirmation พร้อมปุ่มเลื่อนนัด
Files likely touched:
- `src/components/marketplace/booking-panel.tsx`
- `convex/bookings.ts`
- `src/lib/booking.ts`
- `src/lib/line.ts`
Work:
- ต่อยอด booking slice ให้รองรับ `quoteId`, `contactId`, technician placeholder
- ตรวจ slot ว่างแบบ MVP: team/day/window capacity
- ส่ง LINE confirmation: booking ID, date, time, technician name, phone, reschedule button
- เพิ่ม reschedule token และ mutation update slot
Acceptance criteria:
- ไม่สามารถจอง slot เกิน capacity
- confirmed booking ส่ง LINE confirmation ครบ field
- reschedule เปลี่ยน booking slot ได้
Dependencies:
- Quotation builder + LINE push
- Schema foundation
Out of scope:
- ไม่ implement route optimization

### Group 5: Dispatch / On-Site Execution

### Task: Dispatch assignment

Owner: Agent
Category: Technician
Goal: ให้ admin assign technician/team ให้ booking และสร้าง job โดยไม่ double-book
Files likely touched:
- `src/app/admin/dispatch/*`
- `convex/jobs.ts`
- `convex/bookings.ts`
Work:
- แสดง confirmed bookings ที่ยังไม่ assign
- แสดง technician availability และ distance placeholder
- เพิ่ม mutation `jobs.assign`
- กัน technician คนเดียวถูก assign ซ้อนใน window เดียวกัน
- Later flag: route + ETA optimization
Acceptance criteria:
- booking ที่ assign แล้วมี job และ technician
- double-book ถูก reject
Dependencies:
- Booking + availability + confirmation push
Out of scope:
- ไม่ implement payment หรือ on-site photos

### Task: On-site job execution

Owner: Agent
Category: Technician
Goal: ให้ technician check-in, upload before/after photos, และ mark job completed
Files likely touched:
- `src/app/tech/jobs/[id]/*`
- `convex/jobs.ts`
- `src/components/marketplace/uploadthing-image-field.tsx`
Work:
- สร้าง mobile job detail page
- เพิ่ม actions: check-in, mark working, upload before photos, upload after photos, complete
- ใช้ UploadThing limit ตาม README
- เตือนถ้า complete โดยไม่มี before/after photos
Acceptance criteria:
- job completed ต้องมี check-in และ before/after photos
- รูปถูกเก็บใน job record
Dependencies:
- Dispatch assignment
- Integration layer
Out of scope:
- ไม่ implement payment collection

### Group 6: Payment / Review / Retention

### Task: Payment (PromptPay + cash) + receipt

Owner: Agent
Category: Merchant
Goal: รับชำระเงินผ่าน PromptPay QR หรือเงินสด และออก receipt
Files likely touched:
- `src/app/admin/payments/*`
- `src/app/tech/jobs/[id]/pay/*`
- `convex/payments.ts`
- `src/lib/promptpay.ts`
Work:
- Generate PromptPay QR จาก job total
- Cash flow: mark paid manually
- บันทึก payment method, amount, status, paidAt
- Generate receipt URL หรือ receipt record
- Later: transfer, card, tax invoice
Acceptance criteria:
- PromptPay QR แสดงยอดถูกต้อง
- payment status เปลี่ยนเป็น paid
- receipt สร้างได้หลัง paid
Dependencies:
- On-site job execution
- Integration layer
Out of scope:
- ไม่ implement refund หรือ full tax invoice

### Task: Review request

Owner: Agent
Category: Customer
Goal: หลัง payment paid ให้ส่ง review request ทาง LINE สำหรับ Google, Facebook, และ internal review
Files likely touched:
- `convex/reviews.ts`
- `src/lib/line.ts`
- `src/app/review/[token]/*`
Work:
- Trigger review request เมื่อ payment paid
- ส่ง LINE message พร้อม Google/Facebook links และ internal review link
- Internal review page เก็บ rating/comment
- ป้องกัน review token ซ้ำหรือหมดอายุ
Acceptance criteria:
- paid job ส่ง review link
- internal review บันทึก rating/comment ได้
Dependencies:
- Payment (PromptPay + cash) + receipt
Out of scope:
- ไม่ implement moderation หรือ public review wall

### Task: Retention reminders + Book Again

Owner: Agent
Category: Automation
Goal: เตือนลูกค้ากลับมาใช้บริการซ้ำ เช่น ล้างแอร์ทุก 6 เดือน ผ่าน LINE พร้อมปุ่ม Book Again
Files likely touched:
- `convex/retentionReminders.ts`
- `convex/crons.ts`
- `src/lib/line.ts`
- `src/app/book-again/[token]/*`
Work:
- สร้าง reminder หลัง job completed ตาม service interval
- Cron ตรวจ due reminders แล้ว push LINE
- Book Again link เปิด booking flow พร้อม prefill contact/service
- Mark status: scheduled, sent, converted, dismissed
Acceptance criteria:
- ถึง due date แล้วส่ง LINE reminder
- กด Book Again แล้วกลับไป booking flow
- converted reminder ผูกกับ booking ใหม่
Dependencies:
- Review request
- Booking + availability + confirmation push
Out of scope:
- ไม่ implement promotion campaign engine

### Group 7: Dashboard Analytics

### Task: Dashboard funnel

Owner: Agent
Category: Analytics
Goal: แสดง funnel Ads -> Landing Page -> LINE/Call -> Quotation -> Booked -> Completed -> Paid -> Review -> Repeat Customer
Files likely touched:
- `src/app/admin/dashboard/*`
- `convex/dashboardMetrics.ts`
Work:
- Aggregate counts จาก leads, conversations, quotes, bookings, jobs, payments, reviews, retention reminders
- คำนวณ conversion % ระหว่าง stage
- รองรับ date range, source, campaign filters
- ใช้ timezone Asia/Bangkok
Acceptance criteria:
- funnel แสดง count และ conversion % ถูกต้อง
- filter date/source/campaign ทำงาน
- empty state ไม่ error
Dependencies:
- Data foundation
- At least one full sample funnel path
Out of scope:
- ไม่ implement scheduled PDF/export

### Task: KPI metrics

Owner: Agent
Category: Analytics
Goal: แสดง KPI หลัก 8 ตัวให้เจ้าของร้านตัดสินใจเรื่อง ads, staffing, retention
Files likely touched:
- `src/app/admin/dashboard/_components/kpi-cards.tsx`
- `src/app/admin/dashboard/_components/source-table.tsx`
- `convex/dashboardMetrics.ts`
Work:
- คำนวณจำนวน leads
- คำนวณ source breakdown
- คำนวณ conversion rate
- คำนวณ average job value
- คำนวณ revenue per campaign
- คำนวณ new vs returning customers
- คำนวณ repeat usage rate
- คำนวณ average lead response time
Acceptance criteria:
- KPI ทั้ง 8 แสดงค่า
- source/campaign/date filters เปลี่ยนค่าได้ถูกต้อง
- pending response time แสดงสถานะชัดเจน
Dependencies:
- Dashboard funnel
- Payment and conversation timestamps
Out of scope:
- ไม่ implement predictive analytics

---

## 7. Review Checklist

ก่อน implement feature ใด ๆ จากเอกสารนี้ ให้ตรวจ:

- ภาษาและ behavior เหมาะกับตลาดไทย และ LINE เป็น primary channel
- ทุก feature เชื่อมกับ funnel ที่วัดผลได้
- ไม่บังคับลูกค้ากรอก form ยาวถ้ามีทางเลือก chat/CTA ที่เร็วกว่า
- PromptPay, dispatch, on-site photos, review และ retention อยู่ใน flow ครบ
- Task หนึ่ง task มีขอบเขตที่ agent หนึ่งตัวทำได้
- MVP และ Later scope ไม่ปนกัน
- สอดคล้องกับ `booking-slice.md` และไม่ทำลาย lead/booking เดิม
- KPI วัดได้จริงจาก data model ไม่ใช่แค่คำสวย ๆ

## 8. References

- [Home Services Research — Module Guide](./README.md)
- [Booking Slice #1 — Cleaning + AC cleaning](./booking-slice.md)
- [HVAC / Air Conditioning](./hvac.md)
- [Plumbing](./plumbing.md)
- [Electrical](./electrical.md)
- [Cleaning](./cleaning.md)

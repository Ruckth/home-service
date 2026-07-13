import type { AvailabilityConfig, BookingConfig } from "@/lib/booking";

export type ServiceItem = {
  _id?: string;
  title: string;
  description: string;
  category: string;
  priceLabel: string;
  imageUrl: string;
  warrantyLabel?: string;
  booking?: BookingConfig;
};

export type PlaceReview = {
  author: string;
  rating: number;
  comment: string;
  service: string;
};

export type PlaceFaq = {
  question: string;
  answer: string;
};

export type Place = {
  _id?: string;
  name: string;
  slug: string;
  tagline: string;
  description: string;
  city: string;
  area: string;
  mapUrl?: string;
  phone?: string;
  lineUrl?: string;
  facebookUrl?: string;
  coverImageUrl: string;
  galleryImageUrls: string[];
  warrantyLabel?: string;
  faqs?: PlaceFaq[];
  reviews?: PlaceReview[];
  availability?: AvailabilityConfig;
  items: ServiceItem[];
};

// Weekday-friendly arrival windows reused across bookable demo merchants.
const standardArrivalWindows = [
  { start: "09:00", end: "12:00", label: "Morning 09:00–12:00" },
  { start: "13:00", end: "16:00", label: "Afternoon 13:00–16:00" },
  { start: "16:00", end: "19:00", label: "Evening 16:00–19:00" },
];

export const demoPlaces: Place[] = [
  {
    name: "Bangkok Home Fix",
    slug: "bangkok-home-fix",
    tagline: "Fast repairs for condos, shops, and townhomes.",
    description:
      "A compact team for urgent home repairs, leak checks, small electrical work, and maintenance visits around central Bangkok.",
    city: "Bangkok",
    area: "Sukhumvit, Silom, Sathorn",
    mapUrl: "https://maps.google.com/?q=Sukhumvit+Bangkok",
    phone: "02-555-0144",
    lineUrl: "https://line.me/R/ti/p/@homefix",
    facebookUrl: "https://facebook.com",
    coverImageUrl:
      "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=1200&q=80",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1607472586893-edb57bdc0e39?auto=format&fit=crop&w=1200&q=80",
    ],
    warrantyLabel: "7-day workmanship follow-up for standard repairs",
    faqs: [
      {
        question: "Can you handle urgent leaks?",
        answer:
          "Yes. Send photos and location first so the team can confirm call-out timing and parts.",
      },
      {
        question: "Do you quote before visiting?",
        answer:
          "Small standard work starts from the listed price. Hidden leaks and wiring issues need assessment.",
      },
      {
        question: "What happens after the job?",
        answer:
          "The job record keeps photos, notes, payment status, and review follow-up.",
      },
    ],
    reviews: [
      {
        author: "Narin",
        rating: 5,
        service: "Plumbing",
        comment: "Found the leak behind the cabinet and explained the repair before starting.",
      },
      {
        author: "May",
        rating: 4,
        service: "Electrical",
        comment: "Arrived inside the window and fixed two outlets in one visit.",
      },
    ],
    items: [
      {
        title: "Leak inspection and small plumbing repair",
        description:
          "Find water leaks, replace fittings, and stop small drips before they become a wall or ceiling problem.",
        category: "Plumbing",
        priceLabel: "From THB 900",
        warrantyLabel: "7-day leak follow-up",
        imageUrl:
          "https://images.unsplash.com/photo-1607472586893-edb57bdc0e39?auto=format&fit=crop&w=900&q=80",
      },
      {
        title: "Electrical outlet and light fixture visit",
        description:
          "Troubleshoot outlets, switches, ceiling lights, and basic wiring issues for homes and small shops.",
        category: "Electrical",
        priceLabel: "From THB 1,200",
        warrantyLabel: "Safety check included",
        imageUrl:
          "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=900&q=80",
      },
    ],
  },
  {
    name: "Clean Air AC Service",
    slug: "clean-air-ac-service",
    tagline: "Air conditioning cleaning with clear visit windows.",
    description:
      "Book routine AC cleaning, odor checks, and water-drip fixes with photos before and after each visit.",
    city: "Nonthaburi",
    area: "Rattanathibet, Bang Yai, Ngam Wong Wan",
    mapUrl: "https://maps.google.com/?q=Rattanathibet+Nonthaburi",
    phone: "089-555-0188",
    lineUrl: "https://line.me/R/ti/p/@cleanair",
    coverImageUrl:
      "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=1200&q=80",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1558618666-fcd25c85cd64?auto=format&fit=crop&w=1200&q=80",
    ],
    warrantyLabel: "14-day airflow and drain follow-up",
    faqs: [
      {
        question: "How often should I clean AC units?",
        answer:
          "Every 6 months for most homes, or every 3 months for heavy daily usage.",
      },
      {
        question: "Do you take before and after photos?",
        answer:
          "Yes. Technician jobs require before/after photos before completion.",
      },
      {
        question: "Can I add multiple units?",
        answer:
          "Yes. Pick the unit type and count in the booking panel for live price and duration.",
      },
    ],
    reviews: [
      {
        author: "Krit",
        rating: 5,
        service: "AC deep clean",
        comment: "Clear price before booking and the team sent photos after cleaning.",
      },
      {
        author: "Ploy",
        rating: 5,
        service: "AC drain cleaning",
        comment: "Water leak stopped and they reminded me about the next service cycle.",
      },
    ],
    availability: {
      weekdays: [1, 2, 3, 4, 5, 6],
      arrivalWindows: standardArrivalWindows,
      leadTimeDays: 1,
      horizonDays: 14,
    },
    items: [
      {
        title: "Wall unit AC deep clean",
        description:
          "Disassemble, wash filters and drain tray, clear drainage, and check airflow before leaving.",
        category: "Air conditioning",
        priceLabel: "From THB 700 / unit",
        imageUrl:
          "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=900&q=80",
        booking: {
          bookingModel: "instant",
          priceUnit: "per_unit",
          basePrice: 700,
          currency: "THB",
          minUnits: 1,
          durationMinutes: 15,
          durationPerUnit: 45,
          recurringEnabled: true,
          serviceIntervalMonths: 6,
          warrantyLabel: "14-day airflow and drain follow-up",
          checklist: [
            "Protect floor and wall area",
            "Disassemble cover and filters",
            "Wash coil, filter, tray, and drain line",
            "Take after photos and test airflow",
          ],
          unitTypes: [
            { key: "wall", label: "Wall unit", priceMultiplier: 1, durationMinutes: 45 },
            {
              key: "ceiling",
              label: "Ceiling / hanging",
              priceMultiplier: 1.4,
              durationMinutes: 60,
            },
            {
              key: "cassette",
              label: "4-way cassette",
              priceMultiplier: 1.8,
              durationMinutes: 75,
            },
          ],
          addOns: [
            {
              key: "gas",
              label: "Refrigerant top-up check",
              price: 300,
              durationMinutes: 20,
            },
            {
              key: "antibacterial",
              label: "Anti-bacterial coating",
              price: 250,
              durationMinutes: 15,
            },
          ],
        },
      },
      {
        title: "AC not cooling / leaking — repair",
        description:
          "Diagnose weak cooling, water leaks, or noise. We review photos, then quote parts and labour.",
        category: "Air conditioning",
        priceLabel: "Quote after diagnosis",
        warrantyLabel: "Repair warranty quoted by parts used",
        imageUrl:
          "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=900&q=80",
      },
    ],
  },
  {
    name: "Sparkle Home Cleaning",
    slug: "sparkle-home-cleaning",
    tagline: "Maintenance, deep, and move-out cleans priced by your rooms.",
    description:
      "Instant-book house and condo cleaning. Pick a tier, tell us your bedrooms and bathrooms, and see the price and duration before you confirm a slot. Weekly and biweekly plans available.",
    city: "Bangkok",
    area: "Phrom Phong, Thonglor, Ekkamai",
    phone: "02-555-0170",
    lineUrl: "https://line.me/R/ti/p/@sparkleclean",
    coverImageUrl:
      "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=1200&q=80",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1585421514738-01798e348b17?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=1200&q=80",
    ],
    warrantyLabel: "24-hour satisfaction follow-up",
    faqs: [
      {
        question: "Can I set a recurring clean?",
        answer:
          "Yes. Maintenance cleaning supports weekly, biweekly, and monthly schedules.",
      },
      {
        question: "Do I need to be home?",
        answer:
          "Not always. Add access notes for reception, keys, parking, pets, and security rules.",
      },
      {
        question: "What if the move-out clean needs extra work?",
        answer:
          "The merchant confirms request bookings before locking the final scope.",
      },
    ],
    reviews: [
      {
        author: "Anna",
        rating: 5,
        service: "Maintenance clean",
        comment: "Easy recurring setup and the cleaner followed all access notes.",
      },
      {
        author: "Bee",
        rating: 4,
        service: "Move-out clean",
        comment: "Good handover clean. The quote step helped avoid surprise extras.",
      },
    ],
    availability: {
      weekdays: [1, 2, 3, 4, 5, 6],
      arrivalWindows: standardArrivalWindows,
      leadTimeDays: 1,
      horizonDays: 21,
    },
    items: [
      {
        title: "Maintenance clean",
        description:
          "Regular upkeep for a lived-in home: floors, surfaces, kitchen, and bathrooms. Best for weekly or biweekly plans.",
        category: "Cleaning",
        priceLabel: "From THB 500",
        imageUrl:
          "https://images.unsplash.com/photo-1585421514738-01798e348b17?auto=format&fit=crop&w=900&q=80",
        booking: {
          bookingModel: "instant",
          priceUnit: "per_room",
          basePrice: 500,
          currency: "THB",
          perBedroom: 150,
          perBathroom: 200,
          durationMinutes: 60,
          durationPerUnit: 20,
          recurringEnabled: true,
          serviceIntervalMonths: 1,
          warrantyLabel: "24-hour satisfaction follow-up",
          checklist: [
            "Confirm room count and add-ons",
            "Clean floors, kitchen surfaces, and bathrooms",
            "Check access notes and locked areas",
            "Take after photos for handover",
          ],
          addOns: [
            { key: "oven", label: "Inside oven", price: 250, durationMinutes: 25 },
            { key: "fridge", label: "Inside fridge", price: 200, durationMinutes: 20 },
            { key: "windows", label: "Interior windows", price: 300, durationMinutes: 30 },
            { key: "pets", label: "Pets present", price: 100, durationMinutes: 15 },
          ],
        },
      },
      {
        title: "Deep clean",
        description:
          "Top-to-bottom clean including detailed kitchen and bathroom scrubbing, skirting, and reachable glass.",
        category: "Cleaning",
        priceLabel: "From THB 900",
        imageUrl:
          "https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=900&q=80",
        booking: {
          bookingModel: "instant",
          priceUnit: "per_room",
          basePrice: 900,
          currency: "THB",
          perBedroom: 250,
          perBathroom: 300,
          durationMinutes: 120,
          durationPerUnit: 30,
          recurringEnabled: false,
          warrantyLabel: "24-hour satisfaction follow-up",
          checklist: [
            "Confirm priority areas",
            "Deep clean kitchen and bathrooms",
            "Wipe reachable glass and skirting",
            "Final walkthrough photos",
          ],
          addOns: [
            { key: "oven", label: "Inside oven", price: 250, durationMinutes: 25 },
            { key: "fridge", label: "Inside fridge", price: 200, durationMinutes: 20 },
            { key: "windows", label: "Interior windows", price: 300, durationMinutes: 30 },
          ],
        },
      },
      {
        title: "Move-out clean",
        description:
          "End-of-tenancy clean for handover. Higher-variance scope, so we confirm the price for your unit's condition before locking the slot.",
        category: "Cleaning",
        priceLabel: "From THB 1,500 (confirmed)",
        imageUrl:
          "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=900&q=80",
        booking: {
          bookingModel: "request",
          priceUnit: "per_room",
          basePrice: 1500,
          currency: "THB",
          perBedroom: 350,
          perBathroom: 400,
          durationMinutes: 180,
          durationPerUnit: 45,
          requiresSiteVisit: false,
          recurringEnabled: false,
          warrantyLabel: "Handover checklist included",
          checklist: [
            "Confirm handover scope",
            "Clean fixtures, cabinets, floors, and bathrooms",
            "Document wall marks or exclusions",
            "Take completion photos",
          ],
          addOns: [
            { key: "oven", label: "Inside oven", price: 250, durationMinutes: 25 },
            { key: "fridge", label: "Inside fridge", price: 200, durationMinutes: 20 },
            {
              key: "walls",
              label: "Wall mark removal",
              price: 400,
              durationMinutes: 40,
            },
          ],
        },
      },
    ],
  },
  {
    name: "Move Mate Local",
    slug: "move-mate-local",
    tagline: "Small moves, appliance delivery, and pickup jobs.",
    description:
      "A simple way to request local moving help, appliance transport, and same-day pickup jobs with transparent quote notes.",
    city: "Pathum Thani",
    area: "Rangsit, Khlong Luang, Don Mueang",
    phone: "081-555-0122",
    facebookUrl: "https://facebook.com",
    coverImageUrl:
      "https://images.unsplash.com/photo-1600518464441-9154a4dea21b?auto=format&fit=crop&w=1200&q=80",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1600518464441-9154a4dea21b?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1578575437130-527eed3abbec?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1614359835514-92f8ba196357?auto=format&fit=crop&w=1200&q=80",
    ],
    warrantyLabel: "Damage review before final payment",
    faqs: [
      {
        question: "Do you quote from photos?",
        answer:
          "Small moves can start from photos. Larger moves need a survey or video walkthrough.",
      },
      {
        question: "Can I request same-day pickup?",
        answer:
          "Yes, if crew capacity and distance allow. The merchant confirms before dispatch.",
      },
      {
        question: "What should I send first?",
        answer:
          "Send pickup/drop-off areas, item photos, elevator rules, parking, and preferred window.",
      },
    ],
    reviews: [
      {
        author: "Tee",
        rating: 5,
        service: "Small room move",
        comment: "The photo quote was fast and the crew handled condo access smoothly.",
      },
    ],
    items: [
      {
        title: "Small room move",
        description:
          "Move boxes, desks, chairs, shelves, and home basics between nearby condos or houses.",
        category: "Moving",
        priceLabel: "Quote after photos",
        imageUrl:
          "https://images.unsplash.com/photo-1600518464441-9154a4dea21b?auto=format&fit=crop&w=900&q=80",
      },
    ],
  },
];

export function findDemoPlace(slug: string) {
  return demoPlaces.find((place) => place.slug === slug) ?? demoPlaces[0];
}

# Customer: Discovery, Attribution, CTA

## Requirements

- Search must support service, merchant, area, and problem keywords.
- Place page must make the merchant and service category obvious in the first
  viewport.
- Capture `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`,
  `utm_term`, `gclid`, `fbclid`, referrer, landing URL, device, and timestamp.
- Store attribution in session and attach it to leads and bookings.
- Primary CTA order for Thailand: Add LINE, Call Now, Book Online.
- LINE links should carry an attribution ref token when possible.

## Acceptance

- A UTM landing that creates a lead stores source and campaign.
- A UTM landing that creates a booking stores source and campaign.
- Direct visits still work and are marked `direct`.

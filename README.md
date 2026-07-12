This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## UploadThing image uploads

Merchant images upload through UploadThing at `/api/uploadthing`. Create an
UploadThing app token, then add it to `.env.local`:

```bash
UPLOADTHING_TOKEN=
```

The merchant form accepts AVIF, GIF, JPEG, PNG, and WebP images up to 8 MB.

## Email notifications

Email notifications in the Convex queue are sent through Resend. Configure the
following environment variables in the Convex deployment before enabling them:

```bash
RESEND_API_KEY=
RESEND_FROM_EMAIL="Home Service <notifications@your-verified-domain.com>"
```

`RESEND_FROM_EMAIL` must use a domain verified in Resend. Queue entries for
non-email channels remain simulated until their respective transports are
configured.

## Getting Started

This project requires Node 22 and pnpm 11 (see `.node-version` and the
`packageManager`/`engines` fields in `package.json`).

Install dependencies:

```bash
pnpm install
```

Enable the private demo operations API in your local Convex deployment, then
run both development servers in separate terminals:

```bash
pnpm exec convex env set ALLOW_UNAUTHENTICATED_OPS 1
pnpm dev
pnpm convex
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

CI (and other reproducible installs) should use a frozen lockfile install
instead:

```bash
pnpm install --frozen-lockfile
```

For customer, owner, dispatcher, and technician verification, follow the
[role test steps](./docs/home-services/operations/role-test-steps.md).

You can start editing the page by modifying `src/app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

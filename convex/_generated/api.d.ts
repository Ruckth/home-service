/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as assetCarePlans from "../assetCarePlans.js";
import type * as audit from "../audit.js";
import type * as crons from "../crons.js";
import type * as customerCarePassport from "../customerCarePassport.js";
import type * as customerPassport from "../customerPassport.js";
import type * as demoOps from "../demoOps.js";
import type * as fieldService from "../fieldService.js";
import type * as leadsCrm from "../leadsCrm.js";
import type * as marketplace from "../marketplace.js";
import type * as notificationQueue from "../notificationQueue.js";
import type * as notifications from "../notifications.js";
import type * as passportCloseout from "../passportCloseout.js";
import type * as passportCloseoutArgs from "../passportCloseoutArgs.js";
import type * as passportReporting from "../passportReporting.js";
import type * as permissions from "../permissions.js";
import type * as quietHours from "../quietHours.js";
import type * as reporting from "../reporting.js";
import type * as retention from "../retention.js";
import type * as scheduling from "../scheduling.js";
import type * as serviceRecovery from "../serviceRecovery.js";
import type * as seed from "../seed.js";
import type * as workspace from "../workspace.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  assetCarePlans: typeof assetCarePlans;
  audit: typeof audit;
  crons: typeof crons;
  customerCarePassport: typeof customerCarePassport;
  customerPassport: typeof customerPassport;
  demoOps: typeof demoOps;
  fieldService: typeof fieldService;
  leadsCrm: typeof leadsCrm;
  marketplace: typeof marketplace;
  notificationQueue: typeof notificationQueue;
  notifications: typeof notifications;
  passportCloseout: typeof passportCloseout;
  passportCloseoutArgs: typeof passportCloseoutArgs;
  passportReporting: typeof passportReporting;
  permissions: typeof permissions;
  quietHours: typeof quietHours;
  reporting: typeof reporting;
  retention: typeof retention;
  scheduling: typeof scheduling;
  serviceRecovery: typeof serviceRecovery;
  seed: typeof seed;
  workspace: typeof workspace;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};

import axios from "axios";

export const api = axios.create({ baseURL: "/api", timeout: 25_000 });

export function statusOf(error: unknown) {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
}

export function connectionMessage(error: unknown) {
  if (error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError")) {
    return "Another tab is still updating your session. Try again shortly.";
  }
  if (!axios.isAxiosError(error)) return undefined;
  if (statusOf(error) === 503) return "The database is temporarily unavailable. Try again shortly.";
  if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") return "The request took too long. Try again shortly.";
  if (!error.response || statusOf(error) === 502 || statusOf(error) === 504) {
    return "Could not reach the BookMe server. Check your connection and try again.";
  }
}

export type Slot = {
  id: string;
  startsAt: string;
  endsAt: string;
  tenantName: string;
};

export type Booking = {
  id: string;
  slotId: string;
  startsAt: string;
  endsAt: string;
};

export type Owner = {
  id: string;
  email: string;
  tenantId: string;
  role: "ADMIN" | "STAFF";
  tenant: { name: string; slug: string };
};
export type SlotMinutes = 15 | 30 | 45 | 60;
export type AvailabilityRule = { weekday: number; startMin: number; endMin: number };
export type Availability = {
  timezone: string;
  slotMinutes: SlotMinutes;
  rules: AvailabilityRule[];
};
export type DateRange = { from: string; to: string };

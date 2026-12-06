import axios from "axios";

export const api = axios.create({ baseURL: "/api", timeout: 15000 });

export function statusOf(error: unknown) {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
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

export type Owner = { id: string; email: string; tenantId: string };
export type SlotMinutes = 15 | 30 | 45 | 60;
export type AvailabilityRule = { weekday: number; startMin: number; endMin: number };
export type Availability = {
  timezone: string;
  slotMinutes: SlotMinutes;
  rules: AvailabilityRule[];
};
export type DateRange = { from: string; to: string };

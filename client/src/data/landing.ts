import type { IconName } from "../components/Icon";

export const features: { icon: IconName; title: string; description: string }[] = [
  { icon: "sliders", title: "Weekly hours", description: "Set a work window for each open day. Close the days you want to keep free." },
  { icon: "clock", title: "Appointments that fit", description: "Choose 15, 30, 45, or 60 minutes for each booking on your page." },
  { icon: "calendar", title: "Publish ahead", description: "Turn your saved hours into real bookable times for the dates you choose." },
  { icon: "globe", title: "Local time for each guest", description: "Set hours in your business timezone. Guests see appointments in their own." },
  { icon: "link", title: "One public booking link", description: "Share a page guests can use with just their name and email." },
  { icon: "shield", title: "One guest per time", description: "If two guests choose the same time, the first confirmed booking gets it." },
];

export const setupSteps = [
  { title: "Set your hours", description: "Sign in as the owner, pick a timezone, and save the days and times you work." },
  { title: "Publish open times", description: "Choose a date range and create appointments from your saved schedule." },
  { title: "Share your link", description: "Send guests to your booking page. They pick a time and confirm on the spot." },
];

export const exampleQuotes = [
  { name: "Maya Sen", role: "Independent music teacher", initials: "MS", quote: "I teach on three afternoons. I’d only want those lessons showing up on my booking page." },
  { name: "Daniel Park", role: "Portfolio coach", initials: "DP", quote: "My reviews take half an hour. One link would save a few messages every time someone asks for a session." },
  { name: "Leah Ortiz", role: "Studio coordinator", initials: "LO", quote: "The useful part is seeing exactly what a guest sees before sending them the link." },
];

export const questions = [
  { question: "Do my guests need a BookMe account?", answer: "Guests choose an open time and confirm with their name and email. Only the business owner signs in." },
  { question: "How far ahead can I publish times?", answer: "Each publish covers up to 14 days. You can publish a different date range when you’re ready to open more dates." },
  { question: "What happens if two guests pick the same time?", answer: "BookMe confirms the first booking that succeeds. The other guest returns to the open times and keeps their details." },
  { question: "Which timezone will guests see?", answer: "You set weekly hours in the business timezone. The booking page shows times in the guest’s device timezone and labels it beside the calendar." },
  { question: "What happens when I change my weekly hours?", answer: "New times use your latest saved hours. Times you already published and bookings already confirmed are kept." },
  { question: "How can guests change a booking?", answer: "Guests should arrange a change with the business directly. The booking page provides an on-screen confirmation and a calendar download." },
];

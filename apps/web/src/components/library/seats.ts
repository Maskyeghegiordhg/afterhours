/** Seat choices, kept apart from Theatre3D so menus don't load the 3D engine. */
export type SeatId = "front" | "middle" | "back" | "balcony";
export const SEATS_UI: { id: SeatId; label: string }[] = [
  { id: "front", label: "Front" },
  { id: "middle", label: "Middle" },
  { id: "back", label: "Back" },
  { id: "balcony", label: "Balcony" },
];

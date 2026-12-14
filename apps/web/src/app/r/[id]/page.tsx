import { RoomEntry } from "@/components/room/RoomEntry";

// Static export (desktop app / self-hosted server) ships one room page, served for every /r/<id>;
// the client reads the real id from the address bar.
export function generateStaticParams() {
  return [{ id: "_" }];
}

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RoomEntry roomId={id} />;
}

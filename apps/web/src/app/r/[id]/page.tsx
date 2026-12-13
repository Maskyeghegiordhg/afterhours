import { RoomEntry } from "@/components/room/RoomEntry";

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RoomEntry roomId={id} />;
}

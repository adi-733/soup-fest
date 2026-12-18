import { Host } from "../../components/host";
import { isHost } from "../../lib/server/auth";

export default async function HostPage() {
  return <Host initialSession={await isHost()} />;
}

import type { Metadata } from "next";
import { ROUTES } from "@/config/routes";
import { MatchViewer } from "@/features/match/match-viewer";

export const metadata: Metadata = {
  title: "Trận đấu",
  description: "Đấu bóng chuyền 3D với máy, với bạn bè qua mã phòng hoặc xem hai đội máy thi đấu.",
  alternates: { canonical: ROUTES.match },
};

export default function MatchPage() {
  return (
    <main>
      <h1 className="sr-only">Trận đấu bóng chuyền</h1>
      <MatchViewer />
    </main>
  );
}

import type { Metadata } from "next";
import { ROUTES } from "@/config/routes";
import { ArenaViewer } from "@/features/arena/arena-viewer";

export const metadata: Metadata = {
  title: "Nhà thi đấu 3D",
  description: "Mô hình 3D nhà thi đấu bóng chuyền với sân tiêu chuẩn 18 × 9 m.",
  alternates: { canonical: ROUTES.arena },
};

export default function ArenaPage() {
  return (
    <main>
      <h1 className="sr-only">Nhà thi đấu bóng chuyền 3D</h1>
      <ArenaViewer />
    </main>
  );
}

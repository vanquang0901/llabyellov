import type { Metadata } from "next";
import { ROUTES } from "@/config/routes";
import { PlaygroundViewer } from "@/features/playground/playground-viewer";

export const metadata: Metadata = {
  title: "Sân thử động tác",
  description: "Thử 87 động tác bóng chuyền và mô phỏng vật lý quả bóng ngay trên sân 3D.",
  alternates: { canonical: ROUTES.playground },
};

export default function PlaygroundPage() {
  return (
    <main>
      <h1 className="sr-only">Sân thử động tác bóng chuyền</h1>
      <PlaygroundViewer />
    </main>
  );
}

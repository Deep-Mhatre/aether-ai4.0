import { NextRequest } from "next/server";
import { auth } from "@/lib/auth/server";
import type { FileData } from "@/types/workspace";

interface ExportGitHubBody {
  repoName?: string;
  token?: string;
  appTitle?: string | null;
  fileData?: FileData;
}

export async function POST(request: NextRequest) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as ExportGitHubBody;
  const token = body.token?.trim();
  const rawName = body.repoName?.trim() || body.appTitle?.trim() || "aether-app";
  const repoName = rawName
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "aether-app";

  if (!token) {
    return Response.json(
      { message: "GitHub personal access token is required." },
      { status: 400 }
    );
  }
  if (!body.fileData?.files) {
    return Response.json(
      { message: "No generated files to export." },
      { status: 400 }
    );
  }

  const ghHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  try {
    const createRes = await fetch("https://api.github.com/user/repos", {
      method: "POST",
      headers: ghHeaders,
      body: JSON.stringify({
        name: repoName,
        description: `Generated with Aether AI${body.appTitle ? ` — ${body.appTitle}` : ""}`,
        private: false,
        auto_init: false,
      }),
    });

    const repoData = (await createRes.json()) as {
      html_url?: string;
      full_name?: string;
      message?: string;
    };

    if (!createRes.ok || !repoData.full_name || !repoData.html_url) {
      return Response.json(
        { message: repoData.message ?? "Failed to create GitHub repository." },
        { status: createRes.status }
      );
    }

    const pkgJson = JSON.stringify(
      {
        name: repoName,
        version: "0.1.0",
        private: true,
        dependencies: {
          react: "^19.0.0",
          "react-dom": "^19.0.0",
          ...body.fileData.dependencies,
        },
      },
      null,
      2
    );

    const filesToPush: Record<string, string> = {
      "package.json": pkgJson,
    };
    for (const [path, file] of Object.entries(body.fileData.files)) {
      const cleanPath = path.replace(/^\/+/, "");
      if (cleanPath) filesToPush[cleanPath] = file.code;
    }

    for (const [path, content] of Object.entries(filesToPush)) {
      const putRes = await fetch(
        `https://api.github.com/repos/${repoData.full_name}/contents/${path}`,
        {
          method: "PUT",
          headers: ghHeaders,
          body: JSON.stringify({
            message: `Add ${path}`,
            content: Buffer.from(content, "utf8").toString("base64"),
          }),
        }
      );

      if (!putRes.ok) {
        const errData = (await putRes.json().catch(() => ({}))) as {
          message?: string;
        };
        return Response.json(
          {
            message:
              errData.message ?? `Failed to upload ${path} to GitHub.`,
          },
          { status: putRes.status }
        );
      }
    }

    return Response.json({ url: repoData.html_url });
  } catch (error) {
    console.error("GitHub export error:", error);
    return Response.json(
      { message: "Failed to export to GitHub." },
      { status: 500 }
    );
  }
}

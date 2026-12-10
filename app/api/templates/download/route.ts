import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { resolve, sep } from "path";
import { existsSync } from "fs";

export async function GET(request: NextRequest) {
    try {
        const searchParams = request.nextUrl.searchParams;
        const filename = searchParams.get("filename");

        if (!filename) {
            return NextResponse.json({ error: "Filename is required" }, { status: 400 });
        }

        // Security: Prevent directory traversal and restrict to .docx templates
        if (
            filename.includes("..") ||
            filename.includes("/") ||
            filename.includes("\\") ||
            !filename.toLowerCase().endsWith(".docx")
        ) {
            return NextResponse.json({ error: "Invalid filename" }, { status: 400 });
        }

        const templatesDir = resolve(process.cwd(), "public", "templates");
        const filePath = resolve(templatesDir, filename);
        if (!filePath.startsWith(templatesDir + sep)) {
            return NextResponse.json({ error: "Invalid filename" }, { status: 400 });
        }

        if (!existsSync(filePath)) {
            console.error(`Template not found at: ${filePath}`);
            return NextResponse.json({ error: "Template file not found" }, { status: 404 });
        }

        const fileBuffer = await readFile(filePath);
        const safeFilename = filename.replace(/["\r\n]/g, "_");

        return new NextResponse(fileBuffer, {
            headers: {
                "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "Content-Disposition": `attachment; filename="${safeFilename}"`,
            },
        });
    } catch (error) {
        console.error("Download error:", error);
        return NextResponse.json({ error: "Failed to download template" }, { status: 500 });
    }
}

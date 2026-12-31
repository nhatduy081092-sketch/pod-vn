-- Mục Cẩm nang + hàng đợi viết bài Virava (chỉ thêm bảng mới, không đụng dữ liệu cũ)
-- CreateTable
CREATE TABLE "Post" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "seoTitle" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "html" TEXT NOT NULL,
    "cover" TEXT NOT NULL DEFAULT '',
    "keyword" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "publishAt" TIMESTAMP(3),
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ViravaJob" (
    "id" TEXT NOT NULL,
    "no" SERIAL NOT NULL,
    "keyword" TEXT NOT NULL,
    "idea" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "slotAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "submitBody" TEXT,
    "remoteId" TEXT,
    "remoteStatus" TEXT NOT NULL DEFAULT '',
    "maxCredit" INTEGER NOT NULL DEFAULT 0,
    "chargedCredit" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "error" TEXT NOT NULL DEFAULT '',
    "holds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "resultId" TEXT,
    "acked" BOOLEAN NOT NULL DEFAULT false,
    "postId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ViravaJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ViravaSite" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "installId" TEXT NOT NULL,
    "siteKey" TEXT,
    "keyVersion" INTEGER NOT NULL DEFAULT 0,
    "secretSealed" TEXT,
    "connectedAt" TIMESTAMP(3),
    "pending" JSONB,
    "profileHash" TEXT NOT NULL DEFAULT '',
    "profileVersion" INTEGER NOT NULL DEFAULT 0,
    "config" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ViravaSite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Post_slug_key" ON "Post"("slug");

-- CreateIndex
CREATE INDEX "Post_status_publishAt_idx" ON "Post"("status", "publishAt");

-- CreateIndex
CREATE UNIQUE INDEX "ViravaJob_no_key" ON "ViravaJob"("no");

-- CreateIndex
CREATE UNIQUE INDEX "ViravaJob_slotAt_key" ON "ViravaJob"("slotAt");

-- CreateIndex
CREATE UNIQUE INDEX "ViravaJob_idempotencyKey_key" ON "ViravaJob"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ViravaJob_remoteId_key" ON "ViravaJob"("remoteId");

-- CreateIndex
CREATE UNIQUE INDEX "ViravaJob_postId_key" ON "ViravaJob"("postId");

-- CreateIndex
CREATE INDEX "ViravaJob_status_nextAt_idx" ON "ViravaJob"("status", "nextAt");

-- AddForeignKey
ALTER TABLE "ViravaJob" ADD CONSTRAINT "ViravaJob_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE SET NULL ON UPDATE CASCADE;


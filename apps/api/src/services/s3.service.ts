import { addAbortSignal, type Readable } from "stream";
import {
  S3Client,
  CopyObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../config/env.js";

const s3Client = new S3Client({
  region: env.AWS_REGION,
  credentials: {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
  endpoint: env.AWS_S3_ENDPOINT,
  // Required if using Cloudflare R2 or MinIO
  forcePathStyle: !!env.AWS_S3_ENDPOINT,
  // Otherwise presigned upload URLs carry the checksum of an empty file
  requestChecksumCalculation: "WHEN_REQUIRED",
});

// The SDK waits forever for storage that stops answering, and the worker reads
// one file at a time, so a single stuck download would hold up everybody.
const SIZE_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;

export const s3Service = {
  /**
   * The size and type are part of the signature, so storage refuses an upload
   * that differs from what was declared.
   */
  async createPresignedPutUrl(
    key: string,
    contentType: string,
    sizeBytes: number,
  ): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: env.AWS_S3_BUCKET,
      Key: key,
      ContentType: contentType,
      ContentLength: sizeBytes,
    });
    return getSignedUrl(s3Client, command, {
      expiresIn: 600,
      // content-length is signed by default, content-type is not
      signableHeaders: new Set(["content-type"]),
    });
  },

  /**
   * The type and disposition are part of the signature, so they win over
   * whatever is stored with the object, and the reader cannot change them.
   */
  async createPresignedGetUrl(
    key: string,
    options: {
      contentType: string;
      contentDisposition: string;
      expiresInSec: number;
    },
  ): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: env.AWS_S3_BUCKET,
      Key: key,
      ResponseContentType: options.contentType,
      ResponseContentDisposition: options.contentDisposition,
      ResponseCacheControl: "private, no-store",
    });
    return getSignedUrl(s3Client, command, { expiresIn: options.expiresInSec });
  },

  /**
   * Fills one block of memory. Collecting the parts and joining them needs two
   * to three times the size of the file, which is a lot at 50 MB.
   */
  async getObjectBuffer(key: string): Promise<Buffer> {
    const abortSignal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
    const { Body, ContentLength } = await s3Client.send(
      new GetObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }),
      { abortSignal },
    );
    if (!Body || ContentLength === undefined) {
      throw new Error("No data returned from S3");
    }
    const file = Buffer.alloc(ContentLength);
    let position = 0;
    for await (const part of addAbortSignal(abortSignal, Body as Readable)) {
      file.set(part, position);
      position += part.length;
    }
    if (position !== ContentLength) {
      throw new Error("The download from S3 was cut off");
    }
    return file;
  },

  /** Copies inside the bucket, without downloading the file. */
  async copyObject(from: string, to: string): Promise<void> {
    const command = new CopyObjectCommand({
      Bucket: env.AWS_S3_BUCKET,
      CopySource: encodeURI(`${env.AWS_S3_BUCKET}/${from}`),
      Key: to,
    });
    await s3Client.send(command);
  },

  async deleteObject(key: string): Promise<void> {
    const command = new DeleteObjectCommand({
      Bucket: env.AWS_S3_BUCKET,
      Key: key,
    });
    await s3Client.send(command);
  },

  /** Size in bytes of a stored object, or null when it does not exist. */
  async getObjectSize(key: string): Promise<number | null> {
    try {
      const command = new HeadObjectCommand({
        Bucket: env.AWS_S3_BUCKET,
        Key: key,
      });
      const response = await s3Client.send(command, {
        abortSignal: AbortSignal.timeout(SIZE_TIMEOUT_MS),
      });
      return response.ContentLength ?? 0;
    } catch (error) {
      if (
        error instanceof S3ServiceException &&
        (error.name === "NotFound" || error.$metadata.httpStatusCode === 404)
      ) {
        return null;
      }
      throw error;
    }
  },
};

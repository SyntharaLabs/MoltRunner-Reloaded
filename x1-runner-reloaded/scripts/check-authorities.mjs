import { Connection, PublicKey } from "@solana/web3.js";
import { getMint, TOKEN_PROGRAM_ID } from "@solana/spl-token";

const connection = new Connection("https://rpc.mainnet.x1.xyz", "confirmed");

const AGI_MINT = new PublicKey("7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER");
const X1X_MINT = new PublicKey("FBbsu9yUn4R8fe5Ai7FyrspvkALZv9X4A4EYnqsM5ZMd");

console.log("=== AGI Token ===");
const agiMint = await getMint(connection, AGI_MINT);
console.log("Mint Authority:", agiMint.mintAuthority?.toString() || "null");
console.log("Freeze Authority:", agiMint.freezeAuthority?.toString() || "null");

console.log("\n=== X1X Token ===");
const x1xMint = await getMint(connection, X1X_MINT);
console.log("Mint Authority:", x1xMint.mintAuthority?.toString() || "null");
console.log("Freeze Authority:", x1xMint.freezeAuthority?.toString() || "null");

// Check metadata account for AGI
const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const [agiMetadataPDA] = PublicKey.findProgramAddressSync(
  [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), AGI_MINT.toBuffer()],
  METADATA_PROGRAM_ID
);

console.log("\n=== AGI Metadata ===");
const agiMetadata = await connection.getAccountInfo(agiMetadataPDA);
console.log("Metadata exists:", !!agiMetadata);
if (agiMetadata) {
  console.log("Metadata account:", agiMetadataPDA.toString());
}

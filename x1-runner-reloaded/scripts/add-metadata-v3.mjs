import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import fs from "fs";
import path from "path";

const connection = new Connection("https://rpc.mainnet.x1.xyz", "confirmed");
const walletPath = path.join(process.env.HOME, ".config/solana/x1-wallet.json");
const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf-8"))));

const X1X_MINT = new PublicKey("FBbsu9yUn4R8fe5Ai7FyrspvkALZv9X4A4EYnqsM5ZMd");
const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

console.log("Adding metadata to X1X token...");

// Derive metadata PDA
const [metadataPDA] = PublicKey.findProgramAddressSync(
  [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), X1X_MINT.toBuffer()],
  METADATA_PROGRAM_ID
);

console.log("Metadata PDA:", metadataPDA.toString());

// Check if metadata already exists
const existingMetadata = await connection.getAccountInfo(metadataPDA);
if (existingMetadata) {
  console.log("Metadata already exists!");
  process.exit(0);
}

// Build CreateMetadataAccountV3 instruction manually
// Instruction discriminator for CreateMetadataAccountV3 = 33
const name = "X1X";
const symbol = "X1X";
const uri = "https://moltrunner.vercel.app/x1x-metadata.json";

// Serialize the data
function serializeString(str) {
  const bytes = Buffer.from(str, 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length);
  return Buffer.concat([len, bytes]);
}

// DataV2 structure
const nameBytes = serializeString(name);
const symbolBytes = serializeString(symbol);
const uriBytes = serializeString(uri);
const sellerFeeBasisPoints = Buffer.alloc(2);
sellerFeeBasisPoints.writeUInt16LE(0);
const creatorsOption = Buffer.from([0]); // None
const collectionOption = Buffer.from([0]); // None
const usesOption = Buffer.from([0]); // None

const dataV2 = Buffer.concat([
  nameBytes,
  symbolBytes,
  uriBytes,
  sellerFeeBasisPoints,
  creatorsOption,
  collectionOption,
  usesOption,
]);

// CreateMetadataAccountArgsV3
const isMutable = Buffer.from([1]); // true
const collectionDetailsOption = Buffer.from([0]); // None

const args = Buffer.concat([
  dataV2,
  isMutable,
  collectionDetailsOption,
]);

// Full instruction data: discriminator (1 byte = 33) + args
const instructionData = Buffer.concat([
  Buffer.from([33]), // CreateMetadataAccountV3 discriminator
  args,
]);

const keys = [
  { pubkey: metadataPDA, isSigner: false, isWritable: true },
  { pubkey: X1X_MINT, isSigner: false, isWritable: false },
  { pubkey: wallet.publicKey, isSigner: true, isWritable: false }, // mint authority
  { pubkey: wallet.publicKey, isSigner: true, isWritable: true },  // payer
  { pubkey: wallet.publicKey, isSigner: false, isWritable: false }, // update authority
  { pubkey: new PublicKey("11111111111111111111111111111111"), isSigner: false, isWritable: false }, // system program
  { pubkey: new PublicKey("Sysvar1nstructions1111111111111111111111111"), isSigner: false, isWritable: false }, // sysvar instructions (optional but some versions need it)
];

const ix = new TransactionInstruction({
  programId: METADATA_PROGRAM_ID,
  keys,
  data: instructionData,
});

const tx = new Transaction().add(ix);
try {
  const sig = await sendAndConfirmTransaction(connection, tx, [wallet], { skipPreflight: true });
  console.log("Metadata added:", sig);
  console.log("\n✅ X1X token now has metadata! Name: X1X, Symbol: X1X");
} catch (e) {
  console.error("Error:", e.message);
  if (e.logs) console.log("Logs:", e.logs);
}

import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction, SystemProgram } from "@solana/web3.js";
import { createMint, TOKEN_PROGRAM_ID, setAuthority, AuthorityType } from "@solana/spl-token";
import fs from "fs";
import path from "path";

const connection = new Connection("https://rpc.mainnet.x1.xyz", "confirmed");
const walletPath = path.join(process.env.HOME, ".config/solana/x1-wallet.json");
const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf-8"))));

const PROGRAM_ID = new PublicKey("BtEdQBkQQMs1u1wFaMutrzVu54FyQrVWaRf2qpbxWqi4");
const AGI_MINT = new PublicKey("7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER");
const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

console.log("=== STEP 1: Create new X1X token ===");
const x1xMint = await createMint(
  connection,
  wallet,
  wallet.publicKey,
  null,
  9,
  undefined,
  { commitment: "confirmed" },
  TOKEN_PROGRAM_ID
);
console.log("New X1X Mint:", x1xMint.toString());

console.log("\n=== STEP 2: Add metadata (while we're still mint authority) ===");

const [metadataPDA] = PublicKey.findProgramAddressSync(
  [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), x1xMint.toBuffer()],
  METADATA_PROGRAM_ID
);

function serializeString(str) {
  const bytes = Buffer.from(str, 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length);
  return Buffer.concat([len, bytes]);
}

const dataV2 = Buffer.concat([
  serializeString("X1X"),
  serializeString("X1X"),
  serializeString("https://moltrunner.vercel.app/x1x-metadata.json"),
  Buffer.from([0, 0]),
  Buffer.from([0]),
  Buffer.from([0]),
  Buffer.from([0]),
]);

const args = Buffer.concat([dataV2, Buffer.from([1]), Buffer.from([0])]);
const instructionData = Buffer.concat([Buffer.from([33]), args]);

const metadataIx = new TransactionInstruction({
  programId: METADATA_PROGRAM_ID,
  keys: [
    { pubkey: metadataPDA, isSigner: false, isWritable: true },
    { pubkey: x1xMint, isSigner: false, isWritable: false },
    { pubkey: wallet.publicKey, isSigner: true, isWritable: false },
    { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
    { pubkey: wallet.publicKey, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
  ],
  data: instructionData,
});

const metaTx = new Transaction().add(metadataIx);
const metaSig = await sendAndConfirmTransaction(connection, metaTx, [wallet]);
console.log("Metadata added:", metaSig);

console.log("\n=== STEP 3: Derive new State PDA ===");
const [statePda, stateBump] = PublicKey.findProgramAddressSync(
  [Buffer.from("state"), AGI_MINT.toBuffer(), x1xMint.toBuffer()],
  PROGRAM_ID
);
console.log("New State PDA:", statePda.toString());

console.log("\n=== STEP 4: Initialize new state ===");
const burnPerJump = BigInt(100_000_000);
const mintPerJump = BigInt(1_000_000_000);
const maxSupply = BigInt("18400000000000000000");
const curveStartBurn = BigInt(100_000_000_000_000);
const minRateScaled = BigInt(3000);

const initData = Buffer.alloc(8 + 8 * 5);
initData.set([175, 175, 109, 31, 13, 152, 155, 237], 0);
initData.writeBigUInt64LE(burnPerJump, 8);
initData.writeBigUInt64LE(mintPerJump, 16);
initData.writeBigUInt64LE(maxSupply, 24);
initData.writeBigUInt64LE(curveStartBurn, 32);
initData.writeBigUInt64LE(minRateScaled, 40);

const initIx = new TransactionInstruction({
  programId: PROGRAM_ID,
  keys: [
    { pubkey: statePda, isSigner: false, isWritable: true },
    { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
    { pubkey: AGI_MINT, isSigner: false, isWritable: false },
    { pubkey: x1xMint, isSigner: false, isWritable: true },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
  ],
  data: initData,
});

const initTx = new Transaction().add(initIx);
const initSig = await sendAndConfirmTransaction(connection, initTx, [wallet], { skipPreflight: true });
console.log("State initialized:", initSig);

console.log("\n=== STEP 5: Transfer mint authority to State PDA ===");
const authSig = await setAuthority(
  connection,
  wallet,
  x1xMint,
  wallet.publicKey,
  AuthorityType.MintTokens,
  statePda,
  [],
  { commitment: "confirmed" },
  TOKEN_PROGRAM_ID
);
console.log("Authority transferred:", authSig);

console.log("\n========================================");
console.log("✅ X1X REDEPLOYED WITH METADATA!");
console.log("========================================");
console.log("X1X_MINT=" + x1xMint.toString());
console.log("STATE_PDA=" + statePda.toString());
console.log("========================================");

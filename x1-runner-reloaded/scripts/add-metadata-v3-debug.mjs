import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import fs from "fs";
import path from "path";

const connection = new Connection("https://rpc.mainnet.x1.xyz", "confirmed");
const walletPath = path.join(process.env.HOME, ".config/solana/x1-wallet.json");
const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf-8"))));

const X1X_MINT = new PublicKey("FBbsu9yUn4R8fe5Ai7FyrspvkALZv9X4A4EYnqsM5ZMd");
const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

// Derive metadata PDA
const [metadataPDA] = PublicKey.findProgramAddressSync(
  [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), X1X_MINT.toBuffer()],
  METADATA_PROGRAM_ID
);

console.log("Metadata PDA:", metadataPDA.toString());

// Build instruction
function serializeString(str) {
  const bytes = Buffer.from(str, 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length);
  return Buffer.concat([len, bytes]);
}

const name = "X1X";
const symbol = "X1X";
const uri = "https://moltrunner.vercel.app/x1x-metadata.json";

const dataV2 = Buffer.concat([
  serializeString(name),
  serializeString(symbol),
  serializeString(uri),
  Buffer.from([0, 0]), // seller_fee_basis_points
  Buffer.from([0]), // creators: None
  Buffer.from([0]), // collection: None
  Buffer.from([0]), // uses: None
]);

const args = Buffer.concat([
  dataV2,
  Buffer.from([1]), // is_mutable: true
  Buffer.from([0]), // collection_details: None
]);

const instructionData = Buffer.concat([Buffer.from([33]), args]);

const keys = [
  { pubkey: metadataPDA, isSigner: false, isWritable: true },
  { pubkey: X1X_MINT, isSigner: false, isWritable: false },
  { pubkey: wallet.publicKey, isSigner: true, isWritable: false },
  { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
  { pubkey: wallet.publicKey, isSigner: false, isWritable: false },
  { pubkey: new PublicKey("11111111111111111111111111111111"), isSigner: false, isWritable: false },
];

const ix = new TransactionInstruction({
  programId: METADATA_PROGRAM_ID,
  keys,
  data: instructionData,
});

const tx = new Transaction().add(ix);
tx.feePayer = wallet.publicKey;
const { blockhash } = await connection.getLatestBlockhash();
tx.recentBlockhash = blockhash;

const sim = await connection.simulateTransaction(tx);
console.log("Simulation logs:", sim.value.logs);
console.log("Error:", sim.value.err);

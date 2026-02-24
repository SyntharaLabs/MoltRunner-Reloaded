const anchor = require("@coral-xyz/anchor");
const { PublicKey, SystemProgram } = require("@solana/web3.js");
const { TOKEN_PROGRAM_ID } = require("@solana/spl-token");

const PROGRAM_ID = new PublicKey("5cdbgBo3B9PBG76Pc3GqhcPe5CtSxWfLrH2DobpgydcY");
const AGI_MINT = new PublicKey("7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER");
const X1X_MINT = new PublicKey("7z2PRr3SXJsVpvpqSnvMphjbwpWgigFXpXoozqjc3N46");

// Max supply: 1 billion X1X (with 9 decimals)
const MAX_SUPPLY = new anchor.BN("1000000000000000000");

async function main() {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  // Load IDL
  const idl = JSON.parse(require("fs").readFileSync("target/idl/x1_runner.json", "utf8"));
  const program = new anchor.Program(idl, PROGRAM_ID, provider);

  // Derive state PDA
  const [statePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("state"), AGI_MINT.toBuffer(), X1X_MINT.toBuffer()],
    PROGRAM_ID
  );

  console.log("Program ID:", PROGRAM_ID.toString());
  console.log("State PDA:", statePda.toString());
  console.log("AGI Mint:", AGI_MINT.toString());
  console.log("X1X Mint:", X1X_MINT.toString());
  console.log("Authority:", provider.wallet.publicKey.toString());
  console.log("Max Supply:", MAX_SUPPLY.toString());

  try {
    const tx = await program.methods
      .initialize(MAX_SUPPLY)
      .accounts({
        state: statePda,
        authority: provider.wallet.publicKey,
        agiMint: AGI_MINT,
        x1xMint: X1X_MINT,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    console.log("\n✅ Initialized! TX:", tx);
    console.log("State PDA:", statePda.toString());
  } catch (e) {
    console.error("Error:", e.message);
    if (e.logs) console.error("Logs:", e.logs);
  }
}

main().catch(console.error);

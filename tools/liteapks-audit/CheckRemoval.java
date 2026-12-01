import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.zip.Adler32;
import org.jf.dexlib2.Opcode;
import org.jf.dexlib2.Opcodes;
import org.jf.dexlib2.dexbacked.DexBackedDexFile;
import org.jf.dexlib2.iface.ClassDef;
import org.jf.dexlib2.iface.DexFile;
import org.jf.dexlib2.iface.Method;
import org.jf.dexlib2.iface.instruction.Instruction;
import org.jf.dexlib2.iface.instruction.formats.Instruction21c;
import org.jf.dexlib2.iface.reference.StringReference;
import org.jf.dexlib2.immutable.ImmutableDexFile;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction21c;
import org.jf.dexlib2.immutable.reference.ImmutableStringReference;
import org.jf.dexlib2.rewriter.DexRewriter;
import org.jf.dexlib2.rewriter.Rewriter;
import org.jf.dexlib2.rewriter.RewriterModule;
import org.jf.dexlib2.rewriter.Rewriters;
import org.jf.dexlib2.writer.io.MemoryDataStore;
import org.jf.dexlib2.writer.pool.DexPool;

class CheckRemoval {
    static final String AUDITED_DEX_SHA256 = "e1bb448e009586a5bbb26bea7b5b10de37a9d62859ca72db568412586e62611e";
    static final String PROMO_NAMESPACE = "Lcom/zx/";
    static final String COMPANION_REDIRECT = "https://liteapks.com/gmscore-microg.html";
    static final String DISABLED_REDIRECT = "about:blank";
    static final String COMPANION_METHOD = "getGmsCoreDownload";

    static boolean matchesString(Instruction instruction, String value) {
        return instruction instanceof Instruction21c stringInstruction
            && instruction.getOpcode() == Opcode.CONST_STRING
            && stringInstruction.getReference() instanceof StringReference reference
            && reference.getString().equals(value);
    }

    static long countCompanionRedirects(Iterable<? extends ClassDef> classes, String url) {
        long count = 0;
        for (ClassDef definition : classes) {
            for (Method method : definition.getMethods()) {
                if (!method.getName().equals(COMPANION_METHOD) || method.getImplementation() == null) continue;
                for (Instruction instruction : method.getImplementation().getInstructions()) {
                    if (matchesString(instruction, url)) count++;
                }
            }
        }
        return count;
    }

    static Set<String> names(Set<? extends ClassDef> definitions) {
        var result = new LinkedHashSet<String>();
        for (ClassDef definition : definitions) result.add(definition.getType());
        return result;
    }

    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("Provide the path to the audited classes7.dex");
        byte[] input = Files.readAllBytes(Path.of(args[0]));
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(input));
        if (!hash.equals(AUDITED_DEX_SHA256)) throw new IllegalArgumentException("Input SHA-256 differs from the audited DEX");
        DexFile original = new DexBackedDexFile(Opcodes.forDexVersion(35), input);
        var retained = new LinkedHashSet<ClassDef>();
        for (ClassDef definition : original.getClasses()) {
            if (!definition.getType().startsWith(PROMO_NAMESPACE)) retained.add(definition);
        }
        int removed = original.getClasses().size() - retained.size();
        if (removed != 18 || countCompanionRedirects(retained, COMPANION_REDIRECT) != 1) {
            throw new IllegalStateException("Input differs from the audited DEX");
        }

        var rewriter = new DexRewriter(new RewriterModule() {
            @Override public Rewriter<Instruction> getInstructionRewriter(Rewriters rewriters) {
                var normal = super.getInstructionRewriter(rewriters);
                return instruction -> matchesString(instruction, COMPANION_REDIRECT)
                    ? new ImmutableInstruction21c(
                        Opcode.CONST_STRING,
                        ((Instruction21c) instruction).getRegisterA(),
                        new ImmutableStringReference(DISABLED_REDIRECT))
                    : normal.rewrite(instruction);
            }
        });
        DexFile cleanup = rewriter.getDexFileRewriter().rewrite(new ImmutableDexFile(original.getOpcodes(), retained));
        var memory = new MemoryDataStore();
        DexPool.writeTo(memory, cleanup);
        byte[] cleaned = memory.getData();
        DexFile verified = new DexBackedDexFile(original.getOpcodes(), cleaned);
        String markers = new String(cleaned, StandardCharsets.ISO_8859_1).toLowerCase(Locale.ROOT);
        if (!names(verified.getClasses()).equals(names(retained))
            || markers.contains("liteapks") || markers.contains("lcom/zx/") || markers.contains("com.zx.")
            || countCompanionRedirects(verified.getClasses(), DISABLED_REDIRECT) != 1) {
            throw new IllegalStateException("In-memory cleanup verification failed");
        }
        var checksum = new Adler32();
        checksum.update(cleaned, 12, cleaned.length - 12);
        int storedChecksum = ByteBuffer.wrap(cleaned).order(ByteOrder.LITTLE_ENDIAN).getInt(8);
        if ((int)checksum.getValue() != storedChecksum) throw new IllegalStateException("Rejected DEX checksum");
        System.out.println("Removed popup classes: " + removed);
        System.out.println("Neutralized LiteAPKs sign-in companion redirects: 1");
        System.out.println("Reparsed DEX size: " + cleaned.length + " bytes");
        System.out.println("Retained class definitions: " + verified.getClasses().size());
        System.out.println("Remaining LiteAPKs markers in edited DEX: 0");
        System.out.println("DEX checksum verified. No APK or signing-key operation performed.");
    }
}

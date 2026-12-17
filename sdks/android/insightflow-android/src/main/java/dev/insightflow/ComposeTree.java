package dev.insightflow;

import android.graphics.Rect;
import android.view.View;
import androidx.compose.ui.layout.LayoutCoordinatesKt;
import androidx.compose.ui.layout.ModifierInfo;
import androidx.compose.ui.node.RootForTest;
import androidx.compose.ui.semantics.SemanticsActions;
import androidx.compose.ui.semantics.SemanticsConfiguration;
import androidx.compose.ui.semantics.SemanticsConfigurationKt;
import androidx.compose.ui.semantics.SemanticsNode;
import androidx.compose.ui.semantics.SemanticsProperties;
import androidx.compose.ui.semantics.SemanticsPropertyKey;
import androidx.compose.ui.text.AnnotatedString;
import java.util.List;

/**
 * Reads Compose's semantics tree, the description of the interface that screen readers and tests use. Only the calls that
 * have been the same since Compose 1.0 are used; newer ones are tried and done without. Main thread only.
 */
final class ComposeTree {
  private static final SemanticsProperties IS = SemanticsProperties.INSTANCE;
  private static final SemanticsActions CAN = SemanticsActions.INSTANCE;
  /** Compose 1.9 and later: the developer says that other apps must not read this. */
  private static final SemanticsPropertyKey<Boolean> SENSITIVE = sensitiveKey();

  private ComposeTree() {}

  /** Throws NoClassDefFoundError in an app without Compose. */
  static boolean isSupported() {
    return RootForTest.class.getName().length() > 0 && IS != null;
  }

  private static SemanticsPropertyKey<Boolean> sensitiveKey() {
    try {
      return SemanticsProperties.INSTANCE.getIsSensitiveData();
    } catch (LinkageError e) {
      return null;
    }
  }

  static boolean draws(View view) {
    return view instanceof RootForTest;
  }

  private static SemanticsNode root(View view) {
    return ((RootForTest) view).getSemanticsOwner().getUnmergedRootSemanticsNode();
  }

  private static String testTag(SemanticsConfiguration config) {
    return SemanticsConfigurationKt.getOrNull(config, IS.getTestTag());
  }

  private static boolean isHidden(SemanticsConfiguration config) {
    return Privacy.isHiddenTag(testTag(config))
        || (SENSITIVE != null && Boolean.TRUE.equals(SemanticsConfigurationKt.getOrNull(config, SENSITIVE)));
  }

  private static boolean isInput(SemanticsConfiguration config) {
    return config.contains(IS.getEditableText()) || config.contains(CAN.getSetText());
  }

  // ------------------------------------------------------------------ covering

  static void cover(View view, Covers covers) {
    cover(root(view), covers);
  }

  private static void cover(SemanticsNode node, Covers covers) {
    SemanticsConfiguration config = node.getConfig();
    if (isHidden(config) || config.contains(IS.getPassword())) {
      coverAll(node, covers);
      return;
    }
    if (isInput(config)) {
      AnnotatedString typed = SemanticsConfigurationKt.getOrNull(config, IS.getEditableText());
      boolean empty = typed != null && typed.getText().isEmpty();
      if (covers.inputs && !empty) {
        covers.add(window(node));
        return;
      }
      if (Boolean.TRUE.equals(SemanticsConfigurationKt.getOrNull(config, IS.getFocused()))) covers.ignoreChanges(window(node));
    }
    if (covers.text && config.contains(IS.getText())) covers.add(window(node));
    List<SemanticsNode> children = node.getChildren();
    for (int i = 0; i < children.size(); i++) cover(children.get(i), covers);
  }

  /** Covers a node and everything in it, because in Compose children may be drawn outside of their parent. */
  private static void coverAll(SemanticsNode node, Covers covers) {
    covers.add(window(node));
    if (node.getConfig().isMergingSemanticsOfDescendants()) {
      // A node that can be tapped is only as large as what reacts. With testTag(…).background(…).padding(…).clickable(…),
      // the tag is meant for more than that, so what the outermost modifier takes up is covered too.
      List<ModifierInfo> modifiers = node.getLayoutInfo().getModifierInfo();
      if (!modifiers.isEmpty()) covers.add(pixels(LayoutCoordinatesKt.boundsInWindow(modifiers.get(0).getCoordinates())));
    }
    List<SemanticsNode> children = node.getChildren();
    for (int i = 0; i < children.size(); i++) coverAll(children.get(i), covers);
  }

  private static Rect window(SemanticsNode node) {
    return pixels(node.getBoundsInWindow());
  }

  private static Rect pixels(androidx.compose.ui.geometry.Rect r) {
    return new Rect((int) Math.floor(r.getLeft()), (int) Math.floor(r.getTop()),
        (int) Math.ceil(r.getRight()), (int) Math.ceil(r.getBottom()));
  }

  // ------------------------------------------------------------------ taps

  static Compose.Hit find(View view, float x, float y) {
    Search search = new Search(x, y);
    search.visit(root(view));
    SemanticsNode hit = search.reacting != null ? search.reacting : search.deepest;
    return hit == null ? null : new Compose.Hit(search.target(hit), search.reacting != null);
  }

  /** Walks the nodes from back to front and from outside to inside, so the last match is the one the finger touched. */
  private static final class Search {
    private final float x;
    private final float y;
    private SemanticsNode reacting;
    private SemanticsNode deepest;
    private boolean hidden;

    Search(float x, float y) {
      this.x = x;
      this.y = y;
    }

    void visit(SemanticsNode node) {
      SemanticsConfiguration config = node.getConfig();
      androidx.compose.ui.geometry.Rect r = node.getBoundsInRoot();
      boolean inside = x >= r.getLeft() && x < r.getRight() && y >= r.getTop() && y < r.getBottom();
      boolean blocked = Privacy.isBlockedTag(testTag(config));
      if (inside) {
        if (isHidden(config)) hidden = true;
        deepest = node;
        if (blocked || config.contains(CAN.getOnClick())) reacting = node;
      }
      if (blocked) return;
      List<SemanticsNode> children = node.getChildren();
      for (int i = 0; i < children.size(); i++) visit(children.get(i));
    }

    Target target(SemanticsNode node) {
      SemanticsConfiguration config = node.getConfig();
      androidx.compose.ui.geometry.Rect r = node.getBoundsInRoot();
      float width = Math.max(1, r.getRight() - r.getLeft());
      float height = Math.max(1, r.getBottom() - r.getTop());
      String name = name(node);
      return new Target(type(config), name, name == null ? around(node) : null, hidden ? "" : label(node),
          (x - r.getLeft()) / width, (y - r.getTop()) / height);
    }
  }

  private static String name(SemanticsNode node) {
    String tag = testTag(node.getConfig());
    return tag == null || tag.isEmpty() ? null : tag;
  }

  /** The name of the nearest node around this one that has a name. */
  private static String around(SemanticsNode node) {
    String name = null;
    for (SemanticsNode parent = node.getParent(); name == null && parent != null; parent = parent.getParent()) name = name(parent);
    return name;
  }

  private static String type(SemanticsConfiguration config) {
    Object role = SemanticsConfigurationKt.getOrNull(config, IS.getRole());
    if (role != null) return role.toString(); // "Button", "Checkbox"…
    if (isInput(config)) return "TextField";
    return config.contains(IS.getText()) ? "Text" : "View";
  }

  /** The texts in a node, or else the descriptions of its pictures. */
  private static String label(SemanticsNode node) {
    StringBuilder texts = new StringBuilder();
    StringBuilder descriptions = new StringBuilder();
    read(node, node, texts, descriptions);
    return Redact.label(texts.length() > 0 ? texts : descriptions);
  }

  private static void read(SemanticsNode node, SemanticsNode top, StringBuilder texts, StringBuilder descriptions) {
    SemanticsConfiguration config = node.getConfig();
    // Inside an input, what looks like a label can be what was typed, so nothing in there is read.
    if (isHidden(config) || isInput(config)) return;
    // A control inside a control, such as the heart on a product card, has a label of its own.
    if (node != top && config.contains(CAN.getOnClick())) return;
    List<AnnotatedString> text = SemanticsConfigurationKt.getOrNull(config, IS.getText());
    if (text != null) for (AnnotatedString part : text) texts.append(part.getText()).append(' ');
    List<String> description = SemanticsConfigurationKt.getOrNull(config, IS.getContentDescription());
    if (description != null) for (String part : description) descriptions.append(part).append(' ');
    List<SemanticsNode> children = node.getChildren();
    for (int i = 0; i < children.size() && texts.length() < Labels.ENOUGH; i++) {
      read(children.get(i), top, texts, descriptions);
    }
  }
}

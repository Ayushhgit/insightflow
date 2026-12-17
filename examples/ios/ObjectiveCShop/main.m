#import <UIKit/UIKit.h>

@import InsightFlow;

/// An app as they were written for many years: Objective-C, an app delegate that owns the window, and no scenes.
@interface OrdersViewController : UIViewController
@end

@implementation OrdersViewController

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.systemBackgroundColor;
    UIButton *button = [UIButton buttonWithType:UIButtonTypeSystem];
    [button setTitle:@"Order again" forState:UIControlStateNormal];
    [button addTarget:self action:@selector(orderAgain) forControlEvents:UIControlEventTouchUpInside];
    button.frame = CGRectMake(40, 200, 240, 60);
    [self.view addSubview:button];
}

- (void)orderAgain {
    [InsightFlow track:@"ordered_again" properties:@{@"items": @1}];
}

@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>

@property (nonatomic) UIWindow *window;

@end

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions {
    [InsightFlow start];
    self.window = [[UIWindow alloc] initWithFrame:UIScreen.mainScreen.bounds];
    self.window.rootViewController = [OrdersViewController new];
    [self.window makeKeyAndVisible];
    return YES;
}

- (BOOL)application:(UIApplication *)application openURL:(NSURL *)url options:(NSDictionary<UIApplicationOpenURLOptionsKey, id> *)options {
    return YES;
}

@end

int main(int argc, char *argv[]) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass([AppDelegate class]));
    }
}
